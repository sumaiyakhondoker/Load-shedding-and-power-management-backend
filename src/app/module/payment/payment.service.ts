import Stripe from "stripe";
import { Prisma } from "../../../../generated/prisma/client";
import type { UserRole } from "../../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import {
	getCheckoutUrls,
	getStripe,
	verifyStripeWebhook,
} from "../../lib/stripe";
import { AppError } from "../../utils/AppError";
import {
	type InitiatePaymentInput,
	type ListPaymentsQuery,
	paymentIdSchema,
} from "./payment.validation";

const paymentSelect = {
	id: true,
	userId: true,
	outageReportId: true,
	billId: true,
	amount: true,
	currency: true,
	gateway: true,
	gatewayTransactionId: true,
	status: true,
	purpose: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.PaymentSelect;

type Payment = Prisma.PaymentGetPayload<{ select: typeof paymentSelect }>;

const toMinorUnits = (amount: Prisma.Decimal) => amount.times(100).toNumber();

// Serialize Checkout reservations with bill edits, cancellations, and settlement.
const reservePayment = async (
	userId: string,
	billId: string,
	paymentId: string,
) =>
	prisma.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT "id" FROM "electricity_bills" WHERE "id" = ${billId}::uuid AND "customer_id" = ${userId}::uuid FOR UPDATE`;
		const bill = await tx.electricityBill.findFirst({
			where: { id: billId, customerId: userId },
			include: { payments: { where: { status: { in: ["PENDING", "PAID"] } } } },
		});
		if (!bill) throw new AppError(404, "Bill not found");
		if (
			bill.status === "PAID" ||
			bill.payments.some((payment) => payment.status === "PAID")
		) {
			throw new AppError(409, "Bill has already been paid");
		}
		if (bill.status !== "UNPAID" && bill.status !== "OVERDUE") {
			throw new AppError(409, "Bill is not payable");
		}

		const requested = await tx.payment.findUnique({ where: { id: paymentId } });
		if (
			requested &&
			(requested.userId !== userId || requested.billId !== billId)
		) {
			throw new AppError(
				409,
				"Idempotency key is already used for another payment",
			);
		}
		if (requested && requested.status !== "PENDING") {
			throw new AppError(
				409,
				"Payment is no longer pending. Use a new idempotency key",
			);
		}
		const pending = bill.payments.find(
			(payment) => payment.status === "PENDING",
		);
		if (pending) {
			if (
				pending.gateway !== "STRIPE" ||
				pending.userId !== userId ||
				!bill.totalAmount.equals(pending.amount) ||
				bill.currency !== pending.currency
			) {
				throw new AppError(
					409,
					"Pending payment does not match the current bill",
				);
			}
			return { payment: pending, created: false };
		}

		const payment = await tx.payment.create({
			data: {
				id: paymentId,
				userId,
				billId,
				amount: bill.totalAmount,
				currency: bill.currency,
				gateway: "STRIPE",
				status: "PENDING",
				purpose: `Electricity bill ${bill.billNumber}`,
			},
		});
		return { payment, created: true };
	});

const retrieveSession = (stripe: Stripe, sessionId: string) =>
	stripeRequest(() => stripe.checkout.sessions.retrieve(sessionId));

const getCheckoutSession = async (
	stripe: Stripe,
	urls: ReturnType<typeof getCheckoutUrls>,
	{ payment, created }: { payment: Payment; created: boolean },
) => {
	if (payment.gatewayTransactionId) {
		return retrieveSession(stripe, payment.gatewayTransactionId);
	}
	// Stripe can discard idempotency keys after 24 hours. An older attempt
	// without a session ID needs investigation before another charge is allowed.
	if (Date.now() - payment.createdAt.getTime() >= 23 * 60 * 60 * 1000) {
		throw new AppError(
			409,
			"Checkout could not be verified within the retry window. Contact support before starting a new payment",
		);
	}

	const session = await stripeRequest(() =>
		stripe.checkout.sessions.create(
			{
				mode: "payment",
				allowed_payment_method_types: ["card"],
				adaptive_pricing: { enabled: false },
				integration_identifier: "gridline-bills-vqnsarjl",
				line_items: [
					{
						price_data: {
							currency: payment.currency.toLowerCase(),
							unit_amount: toMinorUnits(payment.amount),
							product_data: { name: payment.purpose },
						},
						quantity: 1,
					},
				],
				client_reference_id: payment.id,
				metadata: { paymentId: payment.id },
				...urls,
			},
			{ idempotencyKey: payment.id },
		),
	);
	// An idempotent create can return a saved snapshot of a session that has
	// since completed or expired.
	return created ? session : retrieveSession(stripe, session.id);
};

const initiate = async (
	userId: string,
	idempotencyKey: string,
	input: InitiatePaymentInput,
) => {
	const stripe = getStripe();
	const urls = getCheckoutUrls();
	const billId = input.billId.toLowerCase();
	const paymentId = idempotencyKey.toLowerCase();

	let attempt = await reservePayment(userId, billId, paymentId);
	let session = await getCheckoutSession(stripe, urls, attempt);
	let pending = await reconcileSession(attempt.payment, session);
	if (session.status === "expired" && attempt.payment.id !== paymentId) {
		attempt = await reservePayment(userId, billId, paymentId);
		session = await getCheckoutSession(stripe, urls, attempt);
		pending = await reconcileSession(attempt.payment, session);
	}
	if (!pending || session.status !== "open" || !session.url) {
		throw new AppError(
			409,
			session.status === "expired"
				? "Checkout session expired. Use a new idempotency key"
				: "Checkout session is no longer open. Check payment history",
		);
	}
	return {
		paymentId: attempt.payment.id,
		checkoutUrl: session.url,
		sessionId: session.id,
	};
};

const handleWebhook = async (body: unknown, signature: unknown) => {
	const event = verifyStripeWebhook(body, signature);
	if (event.livemode)
		throw new AppError(400, "Live Stripe events are not accepted");

	switch (event.type) {
		case "checkout.session.completed":
		case "checkout.session.async_payment_succeeded":
		case "checkout.session.async_payment_failed":
		case "checkout.session.expired": {
			const session = event.data.object;
			const paymentId = session.metadata?.paymentId;
			if (!paymentId) return;
			if (
				paymentId !== session.client_reference_id ||
				!paymentIdSchema.safeParse(paymentId).success
			) {
				throw new AppError(
					400,
					"Stripe session has no valid payment reference",
				);
			}
			const payment = await prisma.payment.findUnique({
				where: { id: paymentId },
			});
			if (!payment) throw new AppError(404, "Payment not found");
			await reconcileSession(
				payment,
				session,
				event.type === "checkout.session.async_payment_failed",
			);
		}
	}
};

const stripeRequest = async <T>(request: () => Promise<T>): Promise<T> => {
	try {
		return await request();
	} catch (error) {
		if (error instanceof Stripe.errors.StripeError)
			throw new AppError(
				502,
				"Stripe Checkout is unavailable. Retry with the same idempotency key",
			);
		throw error;
	}
};

const reconcileSession = async (
	payment: Payment,
	session: Stripe.Checkout.Session,
	failed = false,
) => {
	if (
		session.livemode ||
		session.mode !== "payment" ||
		session.metadata?.paymentId !== payment.id ||
		session.client_reference_id !== payment.id ||
		payment.gateway !== "STRIPE" ||
		(payment.gatewayTransactionId !== null &&
			payment.gatewayTransactionId !== session.id) ||
		payment.currency.toLowerCase() !== session.currency ||
		toMinorUnits(payment.amount) !== session.amount_total
	) {
		throw new AppError(400, "Stripe session does not match the payment");
	}
	let status: "PAID" | "FAILED" | "CANCELLED" | undefined;
	if (session.status === "complete" && session.payment_status === "paid")
		status = "PAID";
	else if (session.status === "expired" && session.payment_status === "unpaid")
		status = "CANCELLED";
	else if (failed && session.payment_status === "unpaid") status = "FAILED";

	const billId = payment.billId;
	return prisma.$transaction(async (tx) => {
		if (billId && status) {
			await tx.$queryRaw`SELECT "id" FROM "electricity_bills" WHERE "id" = ${billId}::uuid FOR UPDATE`;
		}
		const updated = await tx.payment.updateMany({
			where: {
				id: payment.id,
				status: "PENDING",
				OR: [
					{ gatewayTransactionId: session.id },
					{ gatewayTransactionId: null },
				],
			},
			data: { status, gatewayTransactionId: session.id },
		});
		if (!updated.count) return false;
		if (!billId || status !== "PAID") return status === undefined;
		const bill = await tx.electricityBill.updateMany({
			where: {
				id: billId,
				customerId: payment.userId,
				status: { in: ["UNPAID", "OVERDUE"] },
				totalAmount: payment.amount,
				currency: payment.currency,
			},
			data: { status: "PAID" },
		});
		if (!bill.count)
			throw new AppError(
				409,
				"Bill could not be marked paid. Investigate the payment",
			);
		return false;
	});
};

type Viewer = { id: string; role: UserRole };

const getById = async (id: string, viewer: Viewer) => {
	const payment = await prisma.payment.findFirst({
		where: { id, ...(viewer.role === "CUSTOMER" ? { userId: viewer.id } : {}) },
		select: paymentSelect,
	});
	if (!payment) throw new AppError(404, "Payment not found");
	const sessionId = payment.gatewayTransactionId;
	if (
		payment.status !== "PENDING" ||
		payment.gateway !== "STRIPE" ||
		!sessionId?.startsWith("cs_")
	) {
		return payment;
	}

	// The return page polls this endpoint. Recover from a delayed or missed
	// webhook using the saved session in the same Stripe Sandbox.
	let session: Stripe.Checkout.Session;
	try {
		session = await retrieveSession(getStripe(), sessionId);
	} catch (error) {
		if (
			error instanceof AppError &&
			(error.statusCode === 502 || error.statusCode === 503)
		) {
			return payment;
		}
		throw error;
	}
	if (session.status === "open") return payment;
	await reconcileSession(payment, session);
	return prisma.payment.findUniqueOrThrow({
		where: { id },
		select: paymentSelect,
	});
};

const getBySessionId = async (sessionId: string, viewer: Viewer) => {
	const payment = await prisma.payment.findFirst({
		where: {
			gateway: "STRIPE",
			gatewayTransactionId: sessionId,
			userId: viewer.id,
		},
		select: { id: true },
	});
	if (!payment) throw new AppError(404, "Payment not found");
	return getById(payment.id, viewer);
};

const list = async (query: ListPaymentsQuery, viewer: Viewer) => {
	const where: Prisma.PaymentWhereInput = {
		...(viewer.role === "CUSTOMER" ? { userId: viewer.id } : {}),
		...(query.status !== undefined ? { status: query.status } : {}),
		...(query.billId !== undefined ? { billId: query.billId } : {}),
	};
	const [payments, total] = await prisma.$transaction(
		[
			prisma.payment.findMany({
				where,
				select: paymentSelect,
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				skip: (query.page - 1) * query.limit,
				take: query.limit,
			}),
			prisma.payment.count({ where }),
		],
		{ isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
	);
	return {
		payments,
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPages: Math.ceil(total / query.limit),
		},
	};
};

export const PaymentService = {
	initiate,
	handleWebhook,
	getById,
	getBySessionId,
	list,
};

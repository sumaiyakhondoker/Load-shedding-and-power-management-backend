import { z } from "zod";
import { PaymentStatus } from "../../../../generated/prisma/enums";

export const initiatePaymentSchema = z.strictObject({
	billId: z.uuid(),
});

export type InitiatePaymentInput = z.infer<typeof initiatePaymentSchema>;

export const idempotencyKeySchema = z.uuid();
export const paymentIdSchema = z.uuid();
export const checkoutSessionIdSchema = z.string().startsWith("cs_").max(255);

export const listPaymentsSchema = z.strictObject({
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(10),
	status: z.enum(PaymentStatus).optional(),
	billId: z.uuid().optional(),
});

export type ListPaymentsQuery = z.infer<typeof listPaymentsSchema>;

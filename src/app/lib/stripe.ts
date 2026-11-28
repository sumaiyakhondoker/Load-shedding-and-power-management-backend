import Stripe from "stripe";
import { z } from "zod";
import config from "../../config";
import { AppError } from "../utils/AppError";

const redirectUrlSchema = z.url({ protocol: /^https?$/ });
let stripe: Stripe | undefined;

export const getStripe = () => {
	if (stripe) return stripe;
	const key = config.stripe_secret_key?.trim();
	if (!key || !/^(sk|rk)_test_\S+$/.test(key)) {
		throw new AppError(
			503,
			"STRIPE_SECRET_KEY must be a Gridline Sandbox API key",
		);
	}
	stripe = new Stripe(key, { timeout: 10_000, maxNetworkRetries: 1 });
	return stripe;
};

export const getCheckoutUrls = () => {
	const success = redirectUrlSchema.safeParse(
		config.stripe_success_url?.trim(),
	);
	const cancel = redirectUrlSchema.safeParse(config.stripe_cancel_url?.trim());
	if (!success.success || !cancel.success) {
		throw new AppError(
			503,
			"STRIPE_SUCCESS_URL and STRIPE_CANCEL_URL must be valid HTTP(S) URLs",
		);
	}
	const successUrl = new URL(success.data);
	successUrl.searchParams.set("session_id", "{CHECKOUT_SESSION_ID}");
	return {
		success_url: successUrl
			.toString()
			.replace("%7BCHECKOUT_SESSION_ID%7D", "{CHECKOUT_SESSION_ID}"),
		cancel_url: cancel.data,
	};
};

export const verifyStripeWebhook = (body: unknown, signature: unknown) => {
	const secret = config.stripe_webhook_secret?.trim();
	if (!secret || !/^whsec_\S+$/.test(secret)) {
		throw new AppError(
			503,
			"STRIPE_WEBHOOK_SECRET must be the Gridline endpoint signing secret",
		);
	}
	if (!Buffer.isBuffer(body) || typeof signature !== "string") {
		throw new AppError(400, "Stripe signature and raw body are required");
	}
	try {
		return Stripe.webhooks.constructEvent(body, signature, secret);
	} catch {
		throw new AppError(400, "Invalid Stripe webhook signature");
	}
};

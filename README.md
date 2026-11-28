# GRIDLINE backend

Express, Prisma, PostgreSQL, Google sign-in, and Stripe Checkout in Test Mode.

## Configuration

Copy the names in `.env.example` into `.env`. Supply the existing database, JWT, admin, `APP_URL`, and Google settings as needed. Use an `rk_test_...` or `sk_test_...` key from Gridline's existing Stripe Sandbox for `STRIPE_SECRET_KEY`. A restricted key needs Checkout Sessions read and write access. Set `STRIPE_SUCCESS_URL` and `STRIPE_CANCEL_URL` to the frontend's `/payment/success` and `/payment/cancel` pages. The backend adds `session_id={CHECKOUT_SESSION_ID}` to the success URL. Checkout uses the amount and currency stored on the bill. `STRIPE_PAYMENT_CURRENCY` sets the default for new bills created with a direct rate. Do not put secrets or demo passwords in Git.

Run `pnpm install`, apply the existing Prisma migrations, then `pnpm dev`. For local webhook forwarding in the Gridline Sandbox, run `stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired --forward-to localhost:5000/api/v1/payments/webhook`. Set local `STRIPE_WEBHOOK_SECRET` to the listener's signing secret and restart the backend. Use a Stripe test card in Checkout. On return, the payment details endpoint can verify a saved pending Checkout Session directly with Stripe. Leaving Checkout can keep the session open until it expires.

In the Gridline Sandbox, configure a snapshot event destination for `POST https://<gridline-backend-host>/api/v1/payments/webhook`. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`. Set the deployed backend's `STRIPE_WEBHOOK_SECRET` to that destination's signing secret. Stripe CLI forwarding and deployed destinations use separate signing secrets. Once a failed delivery is fixed, you can resend it from Stripe Workbench. [Stripe webhook troubleshooting](https://docs.stripe.com/events/manage-webhook-endpoints)

For a deployed frontend, set `APP_URL` to its exact origin so CORS permits credentialed requests. Browser requests that use refresh or logout must send credentials and the frontend origin. The refresh token is only in an HTTP-only cookie; production uses `SameSite=None; Secure` for the separate Vercel frontend and backend origins, while local development uses `SameSite=Lax`. Refresh and logout reject requests without the exact trusted `Origin`. Browsers that block third-party cookies may not restore a session across separate sites; use a same-origin frontend proxy/BFF in that case. Never copy refresh tokens into browser storage.

## Electricity bills and payment API

See the [billing API reference](docs/billing-api.md) for tariff management, bill issuance, outstanding balances, payment history, Stripe Checkout, and dashboard statistics. The reference includes exact endpoints, roles, request bodies, and response types.

## Accounts

Public registration always creates CUSTOMER accounts. Admin role changes remain protected. Google sign-in continues to use the existing account linking flow.

`POST /api/v1/auth/google` accepts a Google Identity Services ID token as `{ "idToken": "..." }`. It verifies the signature, issuer, audience, expiry, and verified email using `GOOGLE_CLIENT_ID`. New Google accounts are always CUSTOMER accounts; an existing password account can only be linked while authenticated as that same customer.

The regular admin seed uses `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Demo sign-in is enabled with `DEMO_ACCOUNTS_ENABLED=true`. Both regular and demo accounts use `DATABASE_URL`. Set all three demo email/password pairs to unique values with passwords of at least 12 characters. The seeder creates missing dedicated demo accounts and leaves existing users unchanged. Run `pnpm seed` after enabling demo mode. Demo credentials stay on the server. `POST /api/v1/auth/demo` accepts `{ "role": "ADMIN" | "TECHNICIAN" | "CUSTOMER" }`, has a dedicated rate limit, and records successful demo logins in the audit log. Set `DEMO_ACCOUNTS_ENABLED=false` to disable this endpoint in a real production environment.

Required authentication settings are `GOOGLE_CLIENT_ID`, `APP_URL`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET`. Demo settings are `DEMO_ACCOUNTS_ENABLED`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD`, `DEMO_TECHNICIAN_EMAIL`, `DEMO_TECHNICIAN_PASSWORD`, `DEMO_CUSTOMER_EMAIL`, and `DEMO_CUSTOMER_PASSWORD`. Keep passwords out of frontend environment variables and source control. The frontend buttons require `NEXT_PUBLIC_DEMO_MODE=true` and `NEXT_PUBLIC_DEMO_BACKEND_ENABLED=true` at build time.

## Verification

Run `pnpm typecheck`, `pnpm lint:check`, and `pnpm build`. Import `postman/payment.postman_collection.json` to exercise payment requests. A real Checkout and signed webhook check additionally require valid Stripe Test Mode credentials, a running database, and Stripe CLI forwarding.

## Vercel deployment

`api/index.ts` is the Vercel Function entry point and imports the bundled `dist/app.js`; `src/server.ts` remains the local listener. The Vercel build command runs `pnpm build`, which generates the Prisma client before tsup bundles the Express app. The function includes `dist/**` so the built ESM app is present at runtime. No static output directory is required for this serverless API; do not configure an empty `public` directory or create one as a deployment workaround.

Configure every name in `.env.example` in the Vercel project, using production database credentials, strong JWT secrets, the deployed frontend origin for `APP_URL`, and the frontend payment success and cancel URLs. Set `NODE_ENV=production`. Stripe settings remain optional until a payment endpoint is used. Use a pooled PostgreSQL connection string suited to serverless traffic. The Prisma adapter limits each function instance to two connections. Do not run seed or migrations on each function invocation.

After confirming the intended database target and migration plan, run the existing migrations once with `pnpm exec prisma migrate deploy --config prisma7.config.ts` in a controlled environment. Run `pnpm seed` once to create the admin account; demo seeding is disabled in production. Then deploy and verify the deployment is READY, responds to `/`, and serves `/api/v1/*` from a Vercel Function. Test the Stripe webhook using the deployed endpoint and its own `whsec_...` signing secret. The published Postman documentation may need its base URL and Stripe webhook endpoint updated to the deployment URL; the API response and payment field names remain unchanged.

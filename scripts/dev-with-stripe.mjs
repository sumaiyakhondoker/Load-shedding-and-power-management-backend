import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env", quiet: true });

const apiKey = process.env.STRIPE_SECRET_KEY?.trim();
if (!apiKey?.startsWith("sk_test_")) {
  console.error("STRIPE_SECRET_KEY must be a Stripe test secret key for local CLI forwarding.");
  process.exit(1);
}
const stripeEnv = { ...process.env, STRIPE_API_KEY: apiKey };

const port = Number(process.env.PORT) || 5000;
try {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
} catch {
  console.error(`Port ${port} is already in use. Stop the other backend before running pnpm dev:stripe.`);
  process.exit(1);
}
const endpoint = `http://localhost:${port}/api/v1/payments/webhook`;
const events = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
].join(",");
const args = ["listen", "--events", events, "--forward-to", endpoint];

const listener = spawn("stripe", args, {
  env: stripeEnv,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let backend;

for (const stream of [listener.stdout, listener.stderr]) {
  createInterface({ input: stream }).on("line", (line) => {
    const signingSecret = line.match(/whsec_\S+/)?.[0];
    if (signingSecret && !backend) {
      backend = spawn("pnpm", ["dev"], {
        env: { ...process.env, STRIPE_WEBHOOK_SECRET: signingSecret },
        detached: true,
        stdio: "inherit",
      });
      backend.on("exit", (code) => {
        if (!stopping) {
          console.error(`Backend stopped (exit ${code ?? "unknown"}).`);
          stop();
          process.exitCode = 1;
        }
      });
    }
    console.log(line.replace(/whsec_\S+/g, "whsec_[hidden]"));
  });
}

console.log(`Stripe events will forward to ${endpoint}`);

let stopping = false;
const stop = (signal = "SIGTERM") => {
  if (stopping) return;
  stopping = true;
  for (const child of [listener, backend]) {
    if (!child?.pid) continue;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
};

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
listener.on("exit", (code) => {
  if (!stopping) {
    console.error(`Stripe listener stopped (exit ${code ?? "unknown"}).`);
    stop();
    process.exitCode = 1;
  }
});

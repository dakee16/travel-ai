/**
 * Vercel entry point. Vercel's Hono preset looks for a default-exported Hono
 * app in src/index.ts; locally, use `pnpm dev:api` (scripts/dev-server.ts).
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createApp } from "./routes.js";
import { servicesFromEnv } from "./services.js";
import { MemoryStore } from "./store.js";

const allowed = process.env.ALLOWED_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean);

const app = new Hono();
app.use("*", cors({ origin: allowed?.length ? allowed : "*" }));
app.route("/", createApp({ store: new MemoryStore(), ...servicesFromEnv() }));

export default app;

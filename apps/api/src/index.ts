/**
 * Vercel entry point. Vercel's Hono preset looks for a default-exported Hono
 * app in src/index.ts; locally, use `pnpm dev:api` (scripts/dev-server.ts).
 */
import { Hono } from "hono";
import { waitUntil } from "@vercel/functions";
import { cors } from "hono/cors";
import { corsOrigin } from "./cors.js";
import { createApp } from "./routes.js";
import { limitsFromEnv } from "./limits.js";
import { servicesFromEnv, storeFromEnv, whatsappFromEnv } from "./services.js";

const app = new Hono();
app.use("*", cors({ origin: corsOrigin(process.env.ALLOWED_ORIGINS), allowHeaders: ["Content-Type", "Authorization"] }));
app.route(
  "/",
  createApp({
    store: storeFromEnv(),
    ...servicesFromEnv(),
    limits: limitsFromEnv(),
    whatsapp: whatsappFromEnv(),
    cronSecret: process.env.CRON_SECRET,
    defer: waitUntil,
  }),
);

export default app;

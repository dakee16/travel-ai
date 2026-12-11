/** Local dev server: `pnpm dev:api`. On Vercel, src/index.ts is used instead. */
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No .env file: run on sample data with plain-text plans.
}

// Import after the env is loaded so the app sees the keys.
const { default: app } = await import("../src/index.js");
const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  const keys = [process.env.DUFFEL_ACCESS_TOKEN ? "Duffel" : "sample data", process.env.ANTHROPIC_API_KEY ? "Claude" : "template text"];
  console.log(`Tragent API on http://localhost:${info.port} · ${keys.join(" · ")}`);
});

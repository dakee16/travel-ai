import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { DuffelProvider, MockProvider, TemplateWriter, createClaudeWriter } from "@tragent/agent";
import { createApp } from "./app.js";
import { MemoryStore } from "./store.js";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No .env file: run on sample data with plain-text plans.
}

const token = process.env.DUFFEL_ACCESS_TOKEN;
const provider = token ? new DuffelProvider(token) : new MockProvider();
const writer = createClaudeWriter() ?? new TemplateWriter();
const port = Number(process.env.PORT ?? 8787);

serve({ fetch: createApp({ store: new MemoryStore(), provider, writer }).fetch, port }, (info) => {
  console.log(`Tragent API on http://localhost:${info.port} · data: ${provider.name} · text: ${writer.name}`);
});

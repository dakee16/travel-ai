import { DuffelProvider, MockProvider, TemplateWriter, createClaudeWriter } from "@tragent/agent";
import { poolDb } from "./db.js";
import { PostgresStore } from "./pgStore.js";
import { MemoryStore, type Store } from "./store.js";

/** Real flights/stays and Claude-written text when keys are set; sample data otherwise. */
export function servicesFromEnv() {
  const token = process.env.DUFFEL_ACCESS_TOKEN;
  return {
    provider: token ? new DuffelProvider(token) : new MockProvider(),
    writer: createClaudeWriter() ?? new TemplateWriter(),
  };
}

/** Supabase Postgres when DATABASE_URL is set; otherwise memory (lost on restart). */
export function storeFromEnv(): Store {
  const url = process.env.DATABASE_URL;
  return url ? new PostgresStore(poolDb(url)) : new MemoryStore();
}

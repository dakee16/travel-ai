import { DuffelProvider, FallbackProvider, MockProvider, TemplateWriter, createClaudeWriter } from "@tragent/agent";
import { poolDb } from "./db.js";
import { PostgresStore } from "./pgStore.js";
import type { WhatsAppDeps } from "./routes.js";
import { MemoryStore, type Store } from "./store.js";
import { GraphSender, RecordingSender } from "./whatsapp/client.js";

/** Real flights/stays and Claude-written text when keys are set; sample data otherwise. */
export function servicesFromEnv() {
  const token = process.env.DUFFEL_ACCESS_TOKEN;
  return {
    // Sample data steps in when Duffel errors or finds nothing (e.g. stays in test mode).
    provider: token ? new FallbackProvider(new DuffelProvider(token), new MockProvider()) : new MockProvider(),
    writer: createClaudeWriter() ?? new TemplateWriter(),
  };
}

/** Supabase Postgres when DATABASE_URL is set; otherwise memory (lost on restart). */
export function storeFromEnv(): Store {
  const url = process.env.DATABASE_URL;
  return url ? new PostgresStore(poolDb(url)) : new MemoryStore();
}

/** The website's address for links in WhatsApp messages: WEB_URL, else the first real site in ALLOWED_ORIGINS. */
export function webUrlFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const site = env.WEB_URL ?? (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).find((s) => /^https:\/\/[^*]+$/.test(s));
  return site?.replace(/\/+$/, "") || undefined;
}

/**
 * WhatsApp through Meta's Cloud API when WHATSAPP_ACCESS_TOKEN and
 * WHATSAPP_PHONE_NUMBER_ID are set. WHATSAPP_DEV=1 runs the chat locally
 * with messages printed instead of sent. Otherwise WhatsApp is off.
 */
export function whatsappFromEnv(env: NodeJS.ProcessEnv = process.env): WhatsAppDeps | undefined {
  const template = env.WHATSAPP_TEMPLATE ? { name: env.WHATSAPP_TEMPLATE, language: env.WHATSAPP_TEMPLATE_LANGUAGE ?? "en_US" } : undefined;
  const webUrl = webUrlFromEnv(env);
  if (env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
    return {
      sender: new GraphSender({
        accessToken: env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
        version: env.WHATSAPP_API_VERSION ?? "v23.0",
        number: env.WHATSAPP_NUMBER,
      }),
      appSecret: env.WHATSAPP_APP_SECRET,
      requireSignature: true,
      verifyToken: env.WHATSAPP_VERIFY_TOKEN,
      template,
      webUrl,
    };
  }
  if (env.WHATSAPP_DEV === "1") {
    return { sender: new RecordingSender(env.WHATSAPP_NUMBER ?? "15550001234", true), requireSignature: false, verifyToken: "dev", template, webUrl };
  }
  return undefined;
}

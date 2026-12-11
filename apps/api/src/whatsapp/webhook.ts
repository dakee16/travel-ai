import { createHmac, timingSafeEqual } from "node:crypto";
import type { WaTo } from "./client.js";

/** One message someone sent Tragent, from Meta's webhook. */
export interface Inbound {
  messageId: string;
  from: WaTo;
  profileName?: string;
  /** When they sent it (ms since 1970). */
  at: number;
  /** What they typed, or the title of the button or list row they tapped. */
  text: string;
  /** The id of the button or list row they tapped, if they tapped one. */
  replyId?: string;
}

/** Meta signs each webhook with the app secret; anything unsigned or wrongly signed is ignored. */
export function signatureValid(rawBody: string, header: string | undefined, appSecret: string) {
  const sent = header?.match(/^sha256=([0-9a-f]{64})$/i)?.[1];
  if (!sent) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const given = Buffer.from(sent, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

interface RawMessage {
  id?: string;
  from?: string;
  from_user_id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  button?: { payload?: string; text?: string };
}

interface RawContact {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string };
}

/**
 * The messages in a webhook delivery. Delivery receipts ("statuses") and
 * message types Tragent doesn't read (photos, voice notes…) come back with
 * empty text, so the chat can say what it understands.
 */
export function parseWebhook(body: unknown): Inbound[] {
  const out: Inbound[] = [];
  const entries = (body as { entry?: { changes?: { field?: string; value?: { contacts?: RawContact[]; messages?: RawMessage[] } }[] }[] })
    ?.entry;
  for (const entry of Array.isArray(entries) ? entries : []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== "messages") continue;
      const contacts = change.value?.contacts ?? [];
      for (const m of change.value?.messages ?? []) {
        if (!m.id || (!m.from && !m.from_user_id)) continue;
        const contact =
          contacts.find((c) => (m.from_user_id && c.user_id === m.from_user_id) || (m.from && c.wa_id === m.from)) ?? contacts[0];
        const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
        out.push({
          messageId: m.id,
          from: {
            ...(m.from ? { phone: m.from.replace(/\D/g, "") } : {}),
            ...(m.from_user_id ? { userId: m.from_user_id } : {}),
          },
          ...(contact?.profile?.name ? { profileName: contact.profile.name } : {}),
          at: m.timestamp ? Number(m.timestamp) * 1000 : Date.now(),
          text: (m.text?.body ?? reply?.title ?? m.button?.text ?? "").trim(),
          ...(reply?.id ? { replyId: reply.id } : m.button?.payload ? { replyId: m.button.payload } : {}),
        });
      }
    }
  }
  return out;
}

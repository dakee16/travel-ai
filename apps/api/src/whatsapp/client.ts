/**
 * Sending WhatsApp messages through Meta's Cloud API (graph.facebook.com).
 * Iko only sends free-form messages within 24 hours of someone's last
 * message; outside that, Meta only allows an approved template.
 */

/** Who to send to: their number when WhatsApp shares it, else their business-scoped user id. */
export interface WaTo {
  phone?: string;
  userId?: string;
}

export type OutMessage =
  | { kind: "text"; text: string }
  | { kind: "buttons"; text: string; buttons: { id: string; title: string }[] }
  | { kind: "list"; text: string; button: string; rows: { id: string; title: string; description?: string }[] }
  | { kind: "template"; name: string; language: string; params: string[] };

export interface WaSender {
  send(to: WaTo, message: OutMessage): Promise<void>;
  /** The number people message, digits only, for wa.me links. */
  number(): Promise<string | undefined>;
  /** Why the last number lookup failed, e.g. "Meta error 190 (HTTP 401)". Never includes the token. */
  lastError?: string;
}

export class WaSendError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

/** Meta's limits on interactive messages. */
const LIMITS = { body: 1024, text: 4096, button: 20, rowTitle: 24, rowDescription: 72, listButton: 20, buttons: 3, rows: 10 };

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** Template parameters can't hold new lines, tabs or more than four spaces in a row. */
const flat = (s: string) => s.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim();

/** The JSON body for POST /{phone-number-id}/messages. */
export function graphPayload(to: WaTo, message: OutMessage): Record<string, unknown> {
  const address = to.phone ? { to: to.phone } : { recipient: to.userId };
  const base = { messaging_product: "whatsapp", recipient_type: "individual", ...address };
  switch (message.kind) {
    case "text":
      return { ...base, type: "text", text: { body: cut(message.text, LIMITS.text), preview_url: false } };
    case "buttons":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: cut(message.text, LIMITS.body) },
          action: {
            buttons: message.buttons
              .slice(0, LIMITS.buttons)
              .map((b) => ({ type: "reply", reply: { id: b.id, title: cut(b.title, LIMITS.button) } })),
          },
        },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: cut(message.text, LIMITS.body) },
          action: {
            button: cut(message.button, LIMITS.listButton),
            sections: [
              {
                title: cut(message.button, LIMITS.rowTitle),
                rows: message.rows.slice(0, LIMITS.rows).map((r) => ({
                  id: r.id,
                  title: cut(r.title, LIMITS.rowTitle),
                  ...(r.description ? { description: cut(r.description, LIMITS.rowDescription) } : {}),
                })),
              },
            ],
          },
        },
      };
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: message.name,
          language: { code: message.language },
          components: message.params.length
            ? [{ type: "body", parameters: message.params.map((p) => ({ type: "text", text: flat(p) || "-" })) }]
            : [],
        },
      };
  }
}

export interface GraphConfig {
  accessToken: string;
  phoneNumberId: string;
  /** Graph API version, e.g. "v23.0". */
  version: string;
  /** Override for the number shown in wa.me links; otherwise looked up once from Meta. */
  number?: string;
}

export class GraphSender implements WaSender {
  private cachedNumber: Promise<string | undefined> | undefined;
  lastError: string | undefined;

  constructor(
    private readonly config: GraphConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(to: WaTo, message: OutMessage) {
    const res = await this.fetchImpl(`https://graph.facebook.com/${this.config.version}/${this.config.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.config.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(graphPayload(to, message)),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } };
      throw new WaSendError(`WhatsApp send failed (${res.status}): ${data.error?.message ?? "no details"}`, data.error?.code);
    }
  }

  number() {
    if (this.config.number) return Promise.resolve(this.config.number.replace(/\D/g, ""));
    this.cachedNumber ??= (async () => {
      const res = await this.fetchImpl(
        `https://graph.facebook.com/${this.config.version}/${this.config.phoneNumberId}?fields=display_phone_number`,
        { headers: { Authorization: `Bearer ${this.config.accessToken}` } },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } };
        const code = body.error?.code;
        this.lastError = `${code ? `Meta error ${code}` : "Meta error"} (HTTP ${res.status})`;
        console.error(`WhatsApp: couldn't look up the business number: ${this.lastError}: ${body.error?.message ?? "no details"}`);
        this.cachedNumber = undefined;
        return undefined;
      }
      this.lastError = undefined;
      const data = (await res.json()) as { display_phone_number?: string };
      return data.display_phone_number?.replace(/\D/g, "") || undefined;
    })();
    return this.cachedNumber;
  }
}

/** Keeps messages instead of sending them: for tests, and for trying the chat locally. */
export class RecordingSender implements WaSender {
  readonly sent: { to: WaTo; message: OutMessage }[] = [];

  constructor(
    private readonly businessNumber = "15550001234",
    private readonly log = false,
  ) {}

  async send(to: WaTo, message: OutMessage) {
    this.sent.push({ to, message });
    if (this.log) console.log(`[whatsapp → ${to.phone ?? to.userId}]`, JSON.stringify(message));
  }

  async number() {
    return this.businessNumber;
  }

  /** Messages sent to one person, as plain text (buttons shown as [Title]). */
  textsTo(who: WaTo) {
    return this.sent
      .filter((s) => (who.phone && s.to.phone === who.phone) || (who.userId && s.to.userId === who.userId))
      .map(({ message: m }) =>
        m.kind === "text"
          ? m.text
          : m.kind === "buttons"
            ? `${m.text}\n${m.buttons.map((b) => `[${b.title}]`).join(" ")}`
            : m.kind === "list"
              ? `${m.text}\n${m.rows.map((r) => `(${r.title})`).join(" ")}`
              : `template ${m.name}: ${m.params.join(" | ")}`,
      );
  }
}

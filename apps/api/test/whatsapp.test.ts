import { createHmac } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MockProvider } from "@iko/agent";
import { createTestDb } from "@iko/db/testing";
import { DEFAULT_LIMITS, type Limits } from "../src/limits.js";
import { PostgresStore, type Db } from "../src/pgStore.js";
import { createApp } from "../src/routes.js";
import { webUrlFromEnv } from "../src/services.js";
import { MemoryStore, type Store } from "../src/store.js";
import { GraphSender, RecordingSender, graphPayload, type OutMessage } from "../src/whatsapp/client.js";
import { parseWebhook, signatureValid } from "../src/whatsapp/webhook.js";

function pgliteDb(db: PGlite | Transaction): Db {
  return {
    query: (text, params) => db.query(text, params) as never,
    transaction: (fn) => ("transaction" in db ? (db as PGlite).transaction((tx) => fn(pgliteDb(tx))) : fn(pgliteDb(db))),
  };
}

const NO_LIMITS = Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([k, r]) => [k, { ...r, limit: 1_000_000 }])) as Limits;
const SECRET = "test-app-secret";

let fullDb: PGlite;
let oldDb: PGlite;
beforeAll(async () => {
  fullDb = await createTestDb();
  oldDb = await createTestDb({ through: "0002" });
}, 60_000);

describe("webhook parsing and sending", () => {
  it("reads texts and taps, with or without a phone number", () => {
    const parsed = parseWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                contacts: [
                  { profile: { name: "Maya R" }, wa_id: "15551110000", user_id: "US.111" },
                  { profile: { name: "Sam" }, user_id: "US.222" },
                ],
                messages: [
                  { from: "15551110000", from_user_id: "US.111", id: "m1", timestamp: "1700000000", type: "text", text: { body: " hi " } },
                  {
                    from_user_id: "US.222",
                    id: "m2",
                    timestamp: "1700000001",
                    type: "interactive",
                    interactive: { type: "button_reply", button_reply: { id: "vote:abc", title: "Plan A" } },
                  },
                  { from_user_id: "US.222", id: "m3", timestamp: "1700000002", type: "image" },
                ],
                statuses: [{ id: "s1", status: "delivered" }],
              },
            },
          ],
        },
      ],
    });
    expect(parsed).toEqual([
      { messageId: "m1", from: { phone: "15551110000", userId: "US.111" }, profileName: "Maya R", at: 1700000000000, text: "hi" },
      { messageId: "m2", from: { userId: "US.222" }, profileName: "Sam", at: 1700000001000, text: "Plan A", replyId: "vote:abc" },
      { messageId: "m3", from: { userId: "US.222" }, profileName: "Sam", at: 1700000002000, text: "" },
    ]);
    expect(parseWebhook({ nonsense: true })).toEqual([]);
  });

  it("checks Meta's signature", () => {
    const body = '{"entry":[]}';
    const sig = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
    expect(signatureValid(body, sig, SECRET)).toBe(true);
    expect(signatureValid(body + " ", sig, SECRET)).toBe(false);
    expect(signatureValid(body, undefined, SECRET)).toBe(false);
    expect(signatureValid(body, "sha256=abc", SECRET)).toBe(false);
  });

  it("builds Cloud API messages within Meta's limits", () => {
    const b = graphPayload({ userId: "US.222" }, {
      kind: "buttons",
      text: "Pick",
      buttons: [{ id: "a", title: "A really long button title here" }, { id: "b", title: "B" }, { id: "c", title: "C" }, { id: "d", title: "D" }],
    }) as { recipient: string; to?: string; interactive: { action: { buttons: { reply: { title: string } }[] } } };
    expect(b.recipient).toBe("US.222");
    expect(b.to).toBeUndefined();
    expect(b.interactive.action.buttons).toHaveLength(3);
    expect(b.interactive.action.buttons[0]!.reply.title).toHaveLength(20);
    const t = graphPayload({ phone: "1555", userId: "US.1" }, { kind: "template", name: "trip_update", language: "en_US", params: ["Maya", "Line\nbreak"] });
    expect(t).toMatchObject({
      to: "1555",
      type: "template",
      template: { name: "trip_update", components: [{ type: "body", parameters: [{ text: "Maya" }, { text: "Line break" }] }] },
    });
  });

  it("finds the website for links", () => {
    expect(webUrlFromEnv({ WEB_URL: "https://iko.example/" })).toBe("https://iko.example");
    expect(webUrlFromEnv({ ALLOWED_ORIGINS: "http://localhost:3000, https://travel-web-*.vercel.app,https://travel-web.vercel.app" })).toBe(
      "https://travel-web.vercel.app",
    );
    expect(webUrlFromEnv({})).toBeUndefined();
  });

  it("says on /health why Meta refused the token, without showing it", async () => {
    let expired = true;
    const fakeFetch = (async () =>
      expired
        ? new Response(JSON.stringify({ error: { code: 190, message: "Error validating access token: Session has expired" } }), { status: 401 })
        : new Response(JSON.stringify({ display_phone_number: "+1 555-184-6603" }), { status: 200 })) as unknown as typeof fetch;
    const sender = new GraphSender({ accessToken: "EAA-secret-token", phoneNumberId: "123", version: "v23.0" }, fakeFetch);
    const app = createApp({
      store: new MemoryStore(),
      provider: new MockProvider(),
      limits: NO_LIMITS,
      whatsapp: { sender, appSecret: SECRET, requireSignature: true },
    });

    const bad = await (await app.request("/health")).json();
    expect(bad).toMatchObject({ whatsapp: "on", whatsappNumber: "Meta error 190 (HTTP 401)" });
    expect(JSON.stringify(bad)).not.toContain("EAA-secret-token");
    expect(await (await app.request("/whatsapp")).json()).toEqual({ available: false });

    expired = false; // a new token was put in
    expect(await (await app.request("/health")).json()).toMatchObject({ whatsappNumber: "ok" });
    expect(await (await app.request("/whatsapp")).json()).toEqual({ available: true, number: "15551846603" });
  });
});

const stores: [string, () => Store][] = [
  ["memory", () => new MemoryStore()],
  ["postgres", () => new PostgresStore(pgliteDb(fullDb))],
  ["postgres set up before 0003", () => new PostgresStore(pgliteDb(oldDb))],
];

describe.each(stores)("WhatsApp chat (%s)", (_label, makeStore) => {
  type App = ReturnType<typeof createApp>;

  function setup(opts: { template?: boolean } = {}) {
    const sender = new RecordingSender("15550001234");
    const pending: Promise<unknown>[] = [];
    const app = createApp({
      store: makeStore(),
      provider: new MockProvider(),
      limits: NO_LIMITS,
      cronSecret: "cron-secret",
      defer: (p) => pending.push(p),
      whatsapp: {
        sender,
        appSecret: SECRET,
        requireSignature: true,
        verifyToken: "verify-me",
        webUrl: "https://iko.test",
        ...(opts.template ? { template: { name: "trip_update", language: "en_US" } } : {}),
      },
    });
    const settle = async () => {
      while (pending.length) await Promise.all(pending.splice(0));
    };
    const call = async (method: string, path: string, o: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
      const res = await app.request(path, {
        method,
        headers: { "Content-Type": "application/json", ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...o.headers },
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
      });
      await settle();
      return res;
    };
    let n = 0;
    /** A person messaging Iko: typed text, or a tap on a button/list row. */
    const say = async (who: { phone: string; name: string; at?: number }, what: string | { id: string; title?: string }) => {
      const id = `wamid.${++n}.${Math.random()}`;
      const timestamp = String(Math.floor((who.at ?? Date.now()) / 1000));
      const message =
        typeof what === "string"
          ? { from: who.phone, id, timestamp, type: "text", text: { body: what } }
          : {
              from: who.phone,
              id,
              timestamp,
              type: "interactive",
              interactive: { type: "button_reply", button_reply: { id: what.id, title: what.title ?? what.id } },
            };
      const body = JSON.stringify({
        object: "whatsapp_business_account",
        entry: [{ id: "waba", changes: [{ field: "messages", value: { contacts: [{ profile: { name: who.name }, wa_id: who.phone }], messages: [message] } }] }],
      });
      const before = sender.sent.length;
      const res = await app.request("/webhooks/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Hub-Signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}` },
        body,
      });
      expect(res.status).toBe(200);
      await settle();
      return { id, replies: sender.sent.slice(before).filter((s) => s.to.phone === who.phone).map((s) => s.message) };
    };
    return { app, sender, call, say, settle };
  }

  // Fresh numbers per test: the Postgres tests share one database.
  let MAYA = { phone: "", name: "Maya Rao" };
  let DAKSH = { phone: "", name: "Daksh" };
  beforeEach(() => {
    const n = String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
    MAYA = { phone: `1555${n}1`, name: "Maya Rao" };
    DAKSH = { phone: `1555${n}2`, name: "Daksh" };
  });
  const last = (replies: OutMessage[]) => replies[replies.length - 1]!;
  const ids = (m: OutMessage) => (m.kind === "buttons" ? m.buttons.map((b) => b.id) : m.kind === "list" ? m.rows.map((r) => r.id) : []);
  const words = (m: OutMessage) => (m.kind === "template" ? m.params.join(" ") : m.text);

  async function newTrip(t: ReturnType<typeof setup>) {
    const res = await t.call("POST", "/trips", {
      body: {
        title: "VEGAA",
        organizerName: "Daksh",
        destination: { name: "Las Vegas", airport: "LAS", latitude: 36.11, longitude: -115.17 },
        dateOptions: [
          { start: "2027-01-28", end: "2027-02-01" },
          { start: "2027-02-11", end: "2027-02-15" },
        ],
      },
    });
    return (await res.json()) as { trip: { code: string; id: string }; memberId: string; token: string };
  }

  /** Answers the four questions with taps and typing. */
  async function answerAll(t: ReturnType<typeof setup>, who: typeof MAYA) {
    let r = await t.say(who, { id: "dates:all", title: "Both work" });
    expect(words(last(r.replies))).toContain("budget");
    r = await t.say(who, "about $1,500");
    expect(words(last(r.replies))).toContain("Which airport");
    r = await t.say(who, "nyc");
    expect(ids(last(r.replies))).toEqual(["origin:JFK", "origin:LGA", "origin:EWR"]);
    r = await t.say(who, { id: "origin:JFK", title: "JFK" });
    expect(words(last(r.replies))).toContain("Anything you need");
    return t.say(who, "2 6");
  }

  it("joins from a trip code, asks the questions, then plans, votes and booking", async () => {
    const t = setup();
    const { trip, token } = await newTrip(t);

    // Maya joins with the trip code and keeps her WhatsApp name's first word.
    let r = await t.say(MAYA, `Hi Iko! I'd like to join "VEGAA" (trip: ${trip.code})`);
    expect(words(last(r.replies))).toContain("Join as Maya?");
    r = await t.say(MAYA, { id: "join:yes", title: "Join as Maya" });
    expect(words(r.replies[0]!)).toContain("You're in, Maya!");
    expect(ids(last(r.replies))).toEqual(["dates:d1", "dates:d2", "dates:all"]);
    const members = ((await (await t.call("GET", `/trips/${trip.code}`)).json()) as { members: { name: string }[] }).members;
    expect(members.map((m) => m.name)).toEqual(["Daksh", "Maya"]);

    // A nonsense budget is asked again; then everything is saved together.
    await t.say(MAYA, { id: "dates:all", title: "Both work" });
    r = await t.say(MAYA, "lots");
    expect(words(r.replies[0]!)).toContain("Type your budget as a number");
    r = await t.say(MAYA, "1.5k");
    r = await t.say(MAYA, "Boston");
    expect(words(last(r.replies))).toContain("Anything you need");
    r = await t.say(MAYA, "pool and nonstop");
    expect(words(last(r.replies))).toMatch(/Saved ✓[\s\S]*Budget: \$1,500[\s\S]*Flying from: BOS[\s\S]*Pool, Nonstop flights[\s\S]*1 of 2 have answered/);

    // Daksh connects his WhatsApp from the trip page with a one-time code.
    const link = (await (await t.call("POST", `/trips/${trip.code}/me/whatsapp`, { token })).json()) as { url: string };
    expect(link.url).toMatch(/^https:\/\/wa\.me\/15550001234\?text=/);
    const text = decodeURIComponent(link.url.split("text=")[1]!);
    expect(text).toMatch(/^Hi Iko! Connect me to "VEGAA" \(code: [a-z0-9]{8}\)$/);
    r = await t.say(DAKSH, text);
    expect(words(r.replies[0]!)).toContain("connected to *VEGAA* as Daksh");
    expect((await (await t.call("GET", `/trips/${trip.code}/me`, { token })).json()) as object).toMatchObject({ whatsapp: { connected: true } });
    // The code works once.
    r = await t.say(DAKSH, text);
    expect(words(r.replies[0]!)).toContain("expired or was already used");

    // Daksh answers last, so he's offered plans straight away.
    r = await answerAll(t, DAKSH);
    expect(words(last(r.replies))).toContain("Everyone's in");
    expect(ids(last(r.replies))).toEqual(["cmd:make", "cmd:status"]);

    // He taps Get plans: both of them get the plans with vote buttons.
    const before = t.sender.sent.length;
    r = await t.say(DAKSH, { id: "cmd:make", title: "Get plans" });
    const toMaya = t.sender.sent.slice(before).filter((s) => s.to.phone === MAYA.phone).map((s) => s.message);
    expect(words(toMaya[0]!)).toMatch(/Plans are ready![\s\S]*\*3 plans for VEGAA\*[\s\S]*Plan A ·[\s\S]*Why:/);
    expect(ids(last(toMaya)).every((id) => id.startsWith("vote:"))).toBe(true);
    const [planA, planB] = ids(last(toMaya)).map((id) => id.slice(5));

    // Maya votes by typing the letter; Daksh taps, and as organizer can lock it in.
    r = await t.say(MAYA, "b");
    expect(words(r.replies[0]!)).toMatch(/Voted for Plan B ✓[\s\S]*1 of 2 voted/);
    r = await t.say(DAKSH, { id: `vote:${planA}`, title: "Plan A" });
    expect(ids(last(r.replies))).toEqual(expect.arrayContaining([`choose:${planA}`, `choose:${planB}`]));
    r = await t.say(DAKSH, { id: `choose:${planB}`, title: "Go with B" });
    const daksh = r.replies.map(words).join("\n");
    expect(daksh).toMatch(/It's decided![\s\S]*Going with Plan B[\s\S]*Your flight[\s\S]*You book the stay for everyone[\s\S]*booking\.com/);

    // Maya got her own flight; she marks it booked.
    const mayaBooking = t.sender.textsTo({ phone: MAYA.phone }).join("\n");
    expect(mayaBooking).toMatch(/Going with Plan B[\s\S]*Your flight:\* BOS → LAS[\s\S]*Daksh books the stay/);
    r = await t.say(MAYA, { id: "booked:flight", title: "I booked my flight" });
    expect(words(r.replies[0]!)).toMatch(/Marked your flight as booked ✓[\s\S]*flights 1 of 2/);
    const booking = (await (await t.call("GET", `/trips/${trip.code}/booking`, { token })).json()) as { group: { name: string; flightBooked: boolean }[] };
    expect(booking.group.find((g) => g.name === "Maya")?.flightBooked).toBe(true);

    // Status and help.
    r = await t.say(MAYA, "status");
    expect(words(r.replies[0]!)).toMatch(/Answered: 2 of 2[\s\S]*1 of 2 voted|2 of 2 voted/);
    r = await t.say(MAYA, "help");
    expect(ids(r.replies[0]!)).toContain("cmd:change");
    expect(ids(r.replies[0]!)).not.toContain("cmd:make");
  });

  it("signs a WhatsApp member in on the site with a one-time link", async () => {
    const t = setup();
    const { trip } = await newTrip(t);
    await t.say(MAYA, `join ${trip.code}`);
    await t.say(MAYA, { id: "join:other", title: "Use another name" });
    let r = await t.say(MAYA, "Maya R");
    expect(words(r.replies[0]!)).toContain("You're in, Maya R!");
    r = await t.say(MAYA, "cancel");
    expect(words(r.replies[0]!)).toContain("stopped asking");
    r = await t.say(MAYA, "trip page");
    const url = words(r.replies[0]!).match(/https:\/\/iko\.test\/t\/\w+\?s=(\w+)/);
    expect(url).not.toBeNull();
    const signin = await t.call("POST", `/trips/${trip.code}/signin`, { body: { code: url![1] } });
    expect(signin.status).toBe(200);
    const { token } = (await signin.json()) as { token: string };
    const me = (await (await t.call("GET", `/trips/${trip.code}/me`, { token })).json()) as { name: string; whatsapp: { connected: boolean } };
    expect(me).toMatchObject({ name: "Maya R", whatsapp: { connected: true } });
    expect((await t.call("POST", `/trips/${trip.code}/signin`, { body: { code: url![1] } })).status).toBe(401);
  });

  it("ignores repeats, refuses bad signatures, and answers Meta's verify check", async () => {
    const t = setup();
    expect(await (await t.app.request("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42")).text()).toBe("42");
    expect((await t.app.request("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42")).status).toBe(403);
    expect((await t.app.request("/webhooks/whatsapp", { method: "POST", body: "{}", headers: { "X-Hub-Signature-256": "sha256=00" } })).status).toBe(401);

    const r = await t.say(MAYA, "hello");
    expect(words(r.replies[0]!)).toContain("I'm Iko");
    // The same delivery again gets no second reply.
    const body = JSON.stringify({
      entry: [{ changes: [{ field: "messages", value: { messages: [{ from: MAYA.phone, id: r.id, timestamp: "1700000000", type: "text", text: { body: "hello" } }] } }] }],
    });
    const before = t.sender.sent.length;
    await t.app.request("/webhooks/whatsapp", {
      method: "POST",
      headers: { "X-Hub-Signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}` },
      body,
    });
    await t.settle();
    expect(t.sender.sent.length).toBe(before);
    expect((await (await t.call("GET", "/whatsapp")).json()) as object).toEqual({ available: true, number: "15550001234" });
  });

  it("respects STOP, uses the template outside 24 hours, and reminds once a day", async () => {
    const t = setup({ template: true });
    const { trip, token } = await newTrip(t);
    const twoDaysAgo = Date.now() - 2 * 86400_000;
    const OLD = { ...MAYA, at: twoDaysAgo };
    await t.say(OLD, `join ${trip.code}`);
    await t.say(OLD, { id: "join:yes" });

    // Reminders need the cron secret.
    expect((await t.call("GET", "/cron/nudges")).status).toBe(401);
    const cron = () => t.call("GET", "/cron/nudges", { headers: { Authorization: "Bearer cron-secret" } });
    const toMaya = () => t.sender.sent.filter((x) => x.to.phone === MAYA.phone).map((x) => x.message);
    let before = toMaya().length;
    expect(await (await cron()).json()).toMatchObject({ ok: true });
    expect(toMaya().slice(before)).toEqual([
      { kind: "template", name: "trip_update", language: "en_US", params: ["Maya", "VEGAA", "the group still needs your dates, budget and home airport"] },
    ]);
    // Not again the same day.
    before = toMaya().length;
    await cron();
    expect(toMaya().length).toBe(before);

    // She replies (now inside the window) and answers; the organizer makes plans on the site.
    await t.say(MAYA, "hi");
    await answerAll(t, MAYA);
    await t.call("PUT", `/trips/${trip.code}/me/constraints`, {
      token,
      body: { dateOptionIds: ["d1"], budget: { amount: 200000, currency: "USD" }, origin: "JFK", mustHaves: [] },
    });
    before = toMaya().length;
    await t.call("POST", `/trips/${trip.code}/plans`, { token });
    expect(words(toMaya()[before]!)).toContain("Plans are ready!");

    // After STOP, group news no longer reaches her, but she still gets answers.
    let r = await t.say(MAYA, "STOP");
    expect(words(r.replies[0]!)).toContain("won't send updates");
    const plans = (await (await t.call("GET", `/trips/${trip.code}/plans`)).json()) as { plans: { id: string }[] };
    before = toMaya().length;
    await t.call("POST", `/trips/${trip.code}/choice`, { token, body: { planId: plans.plans[0]!.id } });
    expect(toMaya().length).toBe(before);
    r = await t.say(MAYA, "book");
    expect(words(r.replies[0]!)).toContain("Going with Plan A");
    r = await t.say(MAYA, "start");
    expect(words(r.replies[0]!)).toContain("Updates are back on");
  });
});

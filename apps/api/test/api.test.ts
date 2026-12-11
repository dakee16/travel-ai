import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@tragent/agent";
import { createTestDb } from "@tragent/db/testing";
import { PostgresStore, type Db } from "../src/pgStore.js";
import { createApp } from "../src/routes.js";
import { MemoryStore, type Store } from "../src/store.js";
import { DEFAULT_LIMITS, type Limits } from "../src/limits.js";

/** These tests are about behaviour, not limits (limits.test.ts covers those). */
const NO_LIMITS = Object.fromEntries(
  Object.entries(DEFAULT_LIMITS).map(([k, r]) => [k, { ...r, limit: 1_000_000 }]),
) as Limits;

function pgliteDb(db: PGlite | Transaction): Db {
  return {
    query: (text, params) => db.query(text, params) as never,
    transaction: (fn) => ("transaction" in db ? (db as PGlite).transaction((tx) => fn(pgliteDb(tx))) : fn(pgliteDb(db))),
  };
}

let pglite: PGlite;
beforeAll(async () => {
  pglite = await createTestDb();
}, 30_000);

const stores: [string, () => Store][] = [
  ["memory", () => new MemoryStore()],
  ["postgres", () => new PostgresStore(pgliteDb(pglite))],
];

const friends = [
  { name: "Maya", origin: "JFK", budget: 150000, dates: ["d1", "d2"], mustHaves: ["own_bed"] },
  { name: "Sam", origin: "EWR", budget: 100000, dates: ["d2"], mustHaves: [] },
  { name: "Leo", origin: "JFK", budget: 130000, dates: ["d2"], mustHaves: ["nonstop"] },
  { name: "Jordan", origin: "BOS", budget: 120000, dates: ["d2"], mustHaves: ["pool"] },
  { name: "Priya", origin: "JFK", budget: 110000, dates: ["d2"], mustHaves: ["beach"] },
];

describe.each(stores)("Tragent API (%s store)", (_label, makeStore) => {
  type App = ReturnType<typeof createApp>;
  const call = (app: App, method: string, path: string, opts: { token?: string; body?: unknown } = {}) =>
    app.request(path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });

  const answers = (f: (typeof friends)[number]) => ({
    dateOptionIds: f.dates,
    budget: { amount: f.budget, currency: "USD" },
    origin: f.origin,
    mustHaves: f.mustHaves,
  });

  async function setUpTrip(app: App = createApp({ store: makeStore(), provider: new MockProvider(), limits: NO_LIMITS })) {
    const created = await call(app, "POST", "/trips", {
      body: {
        title: "Cancún with the crew",
        organizerName: "Alex",
        destination: { name: "Cancún", airport: "CUN", latitude: 21.16, longitude: -86.85 },
        dateOptions: [
          { start: "2027-03-11", end: "2027-03-15" },
          { start: "2027-03-18", end: "2027-03-22" },
        ],
      },
    });
    expect(created.status).toBe(201);
    const { trip, memberId, token } = (await created.json()) as { trip: { id: string; code: string }; memberId: string; token: string };
    const tokens: Record<string, string> = { Alex: token };
    const ids: Record<string, string> = { Alex: memberId };

    const put = await call(app, "PUT", `/trips/${trip.code}/me/constraints`, {
      token,
      body: { dateOptionIds: ["d2"], budget: { amount: 120000, currency: "USD" }, origin: "JFK", mustHaves: ["beach", "nightlife"] },
    });
    expect(put.status).toBe(204);

    for (const f of friends) {
      const res = await call(app, "POST", `/trips/${trip.code}/members`, { body: { name: f.name } });
      expect(res.status).toBe(201);
      const joined = (await res.json()) as { memberId: string; token: string };
      tokens[f.name] = joined.token;
      ids[f.name] = joined.memberId;
      expect((await call(app, "PUT", `/trips/${trip.code}/me/constraints`, { token: joined.token, body: answers(f) })).status).toBe(204);
    }
    return { app, trip, tokens, ids };
  }

  it("creates a trip with a short link code and never shows budgets", async () => {
    const { app, trip } = await setUpTrip();
    expect(trip.code).toMatch(/^[a-z2-9]{10}$/);
    for (const ref of [trip.code, trip.id]) {
      const res = await call(app, "GET", `/trips/${ref}`);
      const body = await res.text();
      expect(res.status).toBe(200);
      expect(body).toContain("Thu Mar 18 – Mon Mar 22");
      expect(body).not.toMatch(/budget|150000|mustHaves|EWR/);
      expect(JSON.parse(body).members.filter((m: { hasAnswered: boolean }) => m.hasAnswered)).toHaveLength(6);
    }
  });

  it("shows you your own answers and nobody else's", async () => {
    const { app, trip, tokens } = await setUpTrip();
    const maya = (await (await call(app, "GET", `/trips/${trip.code}/me`, { token: tokens.Maya })).json()) as {
      name: string;
      constraints: { budget: { amount: number } };
    };
    expect(maya.name).toBe("Maya");
    expect(maya.constraints.budget.amount).toBe(150000);

    expect((await call(app, "GET", `/trips/${trip.code}/me`)).status).toBe(401);
    const forged = tokens.Maya!.replace(/\.(.).*/, ".$1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect((await call(app, "GET", `/trips/${trip.code}/me`, { token: forged })).status).toBe(401);
  });

  it("won't take answers without a token from this trip", async () => {
    const { app, trip, tokens } = await setUpTrip();
    const other = await setUpTrip(app);
    const body = answers(friends[0]!);
    expect((await call(app, "PUT", `/trips/${trip.code}/me/constraints`, { body })).status).toBe(401);
    expect((await call(app, "PUT", `/trips/${other.trip.code}/me/constraints`, { token: tokens.Maya, body })).status).toBe(401);
  });

  it("lets only the organizer get plans, then everyone votes", async () => {
    const { app, trip, tokens } = await setUpTrip();
    expect((await call(app, "POST", `/trips/${trip.code}/plans`, { token: tokens.Maya })).status).toBe(403);

    const res = await call(app, "POST", `/trips/${trip.code}/plans`, { token: tokens.Alex });
    expect(res.status).toBe(201);
    const result = (await res.json()) as { plans: { id: string; facts: { role: string }; perPerson: { amount: number } }[] };
    expect(result.plans.map((p) => p.facts.role)).toEqual(["value", "best_fit", "splurge"]);
    expect(result.plans[1]!.perPerson.amount).toBe(64333); // $643 shown, exact average kept
    expect(JSON.stringify(result)).not.toMatch(/budget"\s*:/);

    const villa = result.plans[1]!.id;
    for (const name of ["Alex", "Maya", "Sam", "Leo"]) {
      expect((await call(app, "PUT", `/trips/${trip.code}/me/vote`, { token: tokens[name], body: { planId: villa } })).status).toBe(200);
    }
    // Changing your mind replaces your vote.
    await call(app, "PUT", `/trips/${trip.code}/me/vote`, { token: tokens.Jordan, body: { planId: result.plans[0]!.id } });
    await call(app, "PUT", `/trips/${trip.code}/me/vote`, { token: tokens.Jordan, body: { planId: villa } });

    const fetched = (await (await call(app, "GET", `/trips/${trip.code}/plans`, { token: tokens.Sam })).json()) as {
      plans: { id: string }[];
      votes: { tally: Record<string, number>; total: number; mine: string | null };
    };
    expect(fetched.plans.map((p) => p.id)).toEqual(result.plans.map((p) => p.id));
    expect(fetched.votes).toEqual({ tally: { [villa]: 5 }, total: 5, mine: villa });
  });

  it("starts a fresh vote when the organizer re-runs plans", async () => {
    const { app, trip, tokens } = await setUpTrip();
    const first = (await (await call(app, "POST", `/trips/${trip.code}/plans`, { token: tokens.Alex })).json()) as { plans: { id: string }[] };
    await call(app, "PUT", `/trips/${trip.code}/me/vote`, { token: tokens.Maya, body: { planId: first.plans[0]!.id } });
    await call(app, "POST", `/trips/${trip.code}/plans`, { token: tokens.Alex });
    const now = (await (await call(app, "GET", `/trips/${trip.code}/plans`)).json()) as { votes: { total: number } };
    expect(now.votes.total).toBe(0);
    const stale = await call(app, "PUT", `/trips/${trip.code}/me/vote`, { token: tokens.Maya, body: { planId: first.plans[0]!.id } });
    expect(stale.status).toBe(404);
  });

  it("splits expenses and settles up with few payments", async () => {
    const { app, trip, tokens, ids } = await setUpTrip();
    await call(app, "POST", `/trips/${trip.code}/expenses`, { token: tokens.Maya, body: { description: "Villa", amount: "1860" } });
    await call(app, "POST", `/trips/${trip.code}/expenses`, { token: tokens.Alex, body: { description: "Groceries", amount: "240.00" } });
    await call(app, "POST", `/trips/${trip.code}/expenses`, { token: tokens.Maya, body: { payerId: ids.Jordan, description: "Catamaran", amount: "540" } });

    expect((await call(app, "GET", `/trips/${trip.code}/balances`)).status).toBe(401);
    const { balances, transfers } = (await (await call(app, "GET", `/trips/${trip.code}/balances`, { token: tokens.Sam })).json()) as {
      balances: { name: string; formatted: string; owes: boolean }[];
      transfers: { fromName: string; toName: string; formatted: string }[];
    };
    expect(balances.find((b) => b.name === "Maya")).toMatchObject({ formatted: "$1,420", owes: false });
    expect(balances.find((b) => b.name === "Sam")).toMatchObject({ formatted: "$440", owes: true });
    expect(transfers).toContainEqual(expect.objectContaining({ fromName: "Alex", toName: "Jordan", formatted: "$100" }));
  });

  it("rejects bad input with clear errors", async () => {
    const { app, trip, tokens } = await setUpTrip();
    const bad = (body: unknown) => call(app, "PUT", `/trips/${trip.code}/me/constraints`, { token: tokens.Sam, body });
    expect((await bad({ dateOptionIds: ["d2"], budget: { amount: 1, currency: "USD" }, origin: "jfk" })).status).toBe(400);
    expect((await bad({ dateOptionIds: ["d9"], budget: { amount: 1, currency: "USD" }, origin: "JFK" })).status).toBe(422);
    expect((await bad({ dateOptionIds: ["d2"], budget: { amount: 1, currency: "EUR" }, origin: "JFK" })).status).toBe(422);
    const mxn = await call(app, "POST", `/trips/${trip.code}/expenses`, { token: tokens.Sam, body: { description: "Taxi", amount: "20", currency: "MXN" } });
    expect(mxn.status).toBe(422);
    expect((await call(app, "GET", "/trips/nope")).status).toBe(404);
  });

  it("explains when there is nothing to plan yet", async () => {
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: NO_LIMITS });
    const created = await call(app, "POST", "/trips", {
      body: {
        title: "Empty",
        organizerName: "Alex",
        destination: { name: "Cancún", airport: "CUN", latitude: 21.16, longitude: -86.85 },
        dateOptions: [{ start: "2027-03-18", end: "2027-03-22" }],
      },
    });
    const { trip, token } = (await created.json()) as { trip: { code: string }; token: string };
    const res = await call(app, "POST", `/trips/${trip.code}/plans`, { token });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { message: string }).message).toMatch(/Nobody has added/);
  });
});

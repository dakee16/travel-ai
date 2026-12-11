import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@tragent/agent";
import { createTestDb } from "@tragent/db/testing";
import { DEFAULT_LIMITS, waitText, type Limits } from "../src/limits.js";
import { PostgresStore, type Db } from "../src/pgStore.js";
import { createApp } from "../src/routes.js";
import { MemoryStore, type Store } from "../src/store.js";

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

let ipCounter = 0;
/** A fresh network address per test, so counters from other tests don't interfere. */
const newIp = () => `203.0.113.${++ipCounter}`;

function tighten(overrides: Partial<Limits>): Limits {
  return { ...DEFAULT_LIMITS, ...overrides };
}

describe.each(stores)("rate limits (%s store)", (_label, makeStore) => {
  const tripBody = {
    title: "Limits test",
    organizerName: "Alex",
    destination: { name: "Cancún", airport: "CUN", latitude: 21.16, longitude: -86.85 },
    dateOptions: [{ start: "2027-03-18", end: "2027-03-22" }],
  };

  const post = (app: ReturnType<typeof createApp>, path: string, ip: string, body: unknown, token?: string) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });

  async function plannableTrip(app: ReturnType<typeof createApp>, ip: string) {
    const created = await post(app, "/trips", ip, tripBody);
    const { trip, token } = (await created.json()) as { trip: { code: string }; token: string };
    await app.request(`/trips/${trip.code}/me/constraints`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dateOptionIds: ["d1"], budget: { amount: 120000, currency: "USD" }, origin: "JFK" }),
    });
    return { code: trip.code, token };
  }

  it("caps new trips per network and says when to try again", async () => {
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: tighten({ createTripPerIpHour: { limit: 2, window: 3600 } }) });
    const ip = newIp();
    expect((await post(app, "/trips", ip, tripBody)).status).toBe(201);
    expect((await post(app, "/trips", ip, tripBody)).status).toBe(201);
    const blocked = await post(app, "/trips", ip, tripBody);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await blocked.json()) as { message: string }).message).toMatch(/Try again in (a minute|\d+ minutes|an hour)\./);
    // Someone on another network isn't affected.
    expect((await post(app, "/trips", newIp(), tripBody)).status).toBe(201);
  });

  it("caps planner runs per trip", async () => {
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: tighten({ plansPerTripHour: { limit: 2, window: 3600 } }) });
    const ip = newIp();
    const { code, token } = await plannableTrip(app, ip);
    expect((await post(app, `/trips/${code}/plans`, ip, {}, token)).status).toBe(201);
    expect((await post(app, `/trips/${code}/plans`, ip, {}, token)).status).toBe(201);
    expect((await post(app, `/trips/${code}/plans`, ip, {}, token)).status).toBe(429);
  });

  it("stops all planner runs at the daily cap", async () => {
    // Limit 1 across everyone: after any run (this one, or an earlier test's in the
    // shared database), another trip on another network is turned away.
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: tighten({ plansGlobalDay: { limit: 1, window: 86400 } }) });
    const first = await plannableTrip(app, newIp());
    const second = await plannableTrip(app, newIp());
    await post(app, `/trips/${first.code}/plans`, newIp(), {}, first.token);
    const b = await post(app, `/trips/${second.code}/plans`, newIp(), {}, second.token);
    expect(b.status).toBe(429);
    expect(((await b.json()) as { message: string }).message).toMatch(/today's planning limit/);
  });

  it("caps vote changes per person", async () => {
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: tighten({ votesPerMemberHour: { limit: 3, window: 3600 } }) });
    const ip = newIp();
    const { code, token } = await plannableTrip(app, ip);
    const plans = (await (await post(app, `/trips/${code}/plans`, ip, {}, token)).json()) as { plans: { id: string }[] };
    const vote = () =>
      app.request(`/trips/${code}/me/vote`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planId: plans.plans[0]!.id }),
      });
    for (let i = 0; i < 3; i++) expect((await vote()).status).toBe(200);
    expect((await vote()).status).toBe(429);
  });
});

describe("limit windows", () => {
  it("open again when the window ends", async () => {
    let now = Date.parse("2026-12-11T14:10:00Z");
    const store = new MemoryStore(() => now);
    expect((await store.hit("k", 3600)).hits).toBe(1);
    const second = await store.hit("k", 3600);
    expect(second).toEqual({ hits: 2, resetIn: 50 * 60 });
    now = Date.parse("2026-12-11T15:00:01Z");
    expect((await store.hit("k", 3600)).hits).toBe(1);
  });

  it("describes waits in plain words", () => {
    expect(waitText(20)).toBe("a minute");
    expect(waitText(700)).toBe("12 minutes");
    expect(waitText(3600)).toBe("an hour");
    expect(waitText(5 * 3600 + 10)).toBe("6 hours");
  });
});

describe("Postgres without migration 0003", () => {
  it("creates the counter table itself instead of failing", async () => {
    const db = await createTestDb();
    await db.exec("drop table public.rate_limits");
    const store = new PostgresStore(pgliteDb(db));
    expect((await store.hit("k", 3600)).hits).toBe(1);
    expect((await store.hit("k", 3600)).hits).toBe(2);
  }, 30_000);
});

describe("/health database check", () => {
  it("names tables a migration hasn't created", async () => {
    const db = await createTestDb();
    await db.exec("drop table public.member_tokens");
    const app = createApp({ store: new PostgresStore(pgliteDb(db)), provider: new MockProvider() });
    const health = (await (await app.request("/health")).json()) as { ok: boolean; db: { missing: string[] } };
    expect(health.ok).toBe(false);
    expect(health.db.missing).toEqual(["member_tokens (migration 0002)"]);
  }, 30_000);

  it("is ok when everything is there", async () => {
    const app = createApp({ store: new PostgresStore(pgliteDb(pglite)), provider: new MockProvider() });
    expect(await (await app.request("/health")).json()).toMatchObject({ ok: true, store: "postgres" });
  });

  it("explains connection failures without leaking details", async () => {
    const { describeDbError } = await import("../src/pgStore.js");
    expect(describeDbError({ code: "28P01", message: 'password authentication failed for user "postgres.abc"' })).toBe(
      "wrong database password in DATABASE_URL",
    );
    expect(describeDbError({ code: "ENOTFOUND" })).toMatch(/host not found/);
  });
});

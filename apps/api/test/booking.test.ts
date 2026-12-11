import { readFileSync } from "node:fs";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@tragent/agent";
import { createTestDb, migrationsDir } from "@tragent/db/testing";
import { flightSearchUrl, staySearchUrls } from "../src/booking.js";
import { DEFAULT_LIMITS, type Limits } from "../src/limits.js";
import { AUTO_MIGRATIONS, PostgresStore, type Db } from "../src/pgStore.js";
import { createApp } from "../src/routes.js";
import { MemoryStore, type Store } from "../src/store.js";

function pgliteDb(db: PGlite | Transaction): Db {
  return {
    query: (text, params) => db.query(text, params) as never,
    transaction: (fn) => ("transaction" in db ? (db as PGlite).transaction((tx) => fn(pgliteDb(tx))) : fn(pgliteDb(db))),
  };
}

const NO_LIMITS = Object.fromEntries(Object.entries(DEFAULT_LIMITS).map(([k, r]) => [k, { ...r, limit: 1_000_000 }])) as Limits;

let fullDb: PGlite;
let oldDb: PGlite;
beforeAll(async () => {
  fullDb = await createTestDb();
  // A database set up before migrations 0003+ existed, like the live one.
  oldDb = await createTestDb({ through: "0002" });
}, 60_000);

describe("booking links", () => {
  it("fills in airports and dates for flights", () => {
    const url = flightSearchUrl({ origin: "JFK", destination: "LAS", depart: "2027-01-28", return: "2027-02-01" });
    expect(url).toBe(
      "https://www.google.com/travel/flights?q=Flights%20from%20JFK%20to%20LAS%20on%202027-01-28%20through%202027-02-01",
    );
  });

  it("fills in place, dates and group size for stays", () => {
    const { booking, airbnb } = staySearchUrls({ place: "Las Vegas", checkIn: "2027-01-28", checkOut: "2027-02-01", guests: 4, rooms: 2 });
    expect(booking).toBe(
      "https://www.booking.com/searchresults.html?ss=Las+Vegas&checkin=2027-01-28&checkout=2027-02-01&group_adults=4&no_rooms=2&group_children=0",
    );
    expect(airbnb).toBe("https://www.airbnb.com/s/Las-Vegas/homes?checkin=2027-01-28&checkout=2027-02-01&adults=4");
  });
});

describe("automatic migrations", () => {
  it("match the SQL files in supabase/migrations", () => {
    const squash = (s: string) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").replace(/\s*([(),;])\s*/g, "$1").trim();
    for (const m of AUTO_MIGRATIONS) {
      const file = squash(readFileSync(`${migrationsDir}${m.name}.sql`, "utf8"));
      for (const statement of m.statements) expect(file).toContain(squash(statement));
    }
  });
});

const stores: [string, () => Store][] = [
  ["memory", () => new MemoryStore()],
  ["postgres", () => new PostgresStore(pgliteDb(fullDb))],
  ["postgres set up before 0003", () => new PostgresStore(pgliteDb(oldDb))],
];

describe.each(stores)("locking in a plan and booking (%s)", (_label, makeStore) => {
  type App = ReturnType<typeof createApp>;
  const call = (app: App, method: string, path: string, opts: { token?: string; body?: unknown } = {}) =>
    app.request(path, {
      method,
      headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });

  async function tripWithPlans() {
    const app = createApp({ store: makeStore(), provider: new MockProvider(), limits: NO_LIMITS });
    const created = (await (
      await call(app, "POST", "/trips", {
        body: {
          title: "Vegas",
          organizerName: "Daksh",
          destination: { name: "Las Vegas", airport: "LAS", latitude: 36.11, longitude: -115.17 },
          dateOptions: [{ start: "2027-01-28", end: "2027-02-01" }],
        },
      })
    ).json()) as { trip: { code: string }; token: string; memberId: string };
    const code = created.trip.code;
    const tokens: Record<string, string> = { Daksh: created.token };
    const ids: Record<string, string> = { Daksh: created.memberId };
    const answer = (origin: string) => ({ dateOptionIds: ["d1"], budget: { amount: 150000, currency: "USD" }, origin });
    await call(app, "PUT", `/trips/${code}/me/constraints`, { token: tokens.Daksh, body: answer("JFK") });
    for (const [name, origin] of [["Maya", "JFK"], ["Sam", "EWR"]] as const) {
      const joined = (await (await call(app, "POST", `/trips/${code}/members`, { body: { name } })).json()) as { token: string; memberId: string };
      tokens[name] = joined.token;
      ids[name] = joined.memberId;
      await call(app, "PUT", `/trips/${code}/me/constraints`, { token: joined.token, body: answer(origin) });
    }
    const plans = (await (await call(app, "POST", `/trips/${code}/plans`, { token: tokens.Daksh })).json()) as {
      plans: { id: string; facts: { letter: string } }[];
    };
    return { app, code, tokens, ids, plans: plans.plans };
  }

  it("lets only the organizer lock in a plan from the latest round", async () => {
    const { app, code, tokens, plans } = await tripWithPlans();
    expect((await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Maya, body: { planId: plans[1]!.id } })).status).toBe(403);
    expect((await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Daksh, body: { planId: "nope" } })).status).toBe(404);
    const res = await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Daksh, body: { planId: plans[1]!.id } });
    expect(res.status).toBe(200);
    const fetched = (await (await call(app, "GET", `/trips/${code}/plans`)).json()) as { choice: { planId: string } };
    expect(fetched.choice.planId).toBe(plans[1]!.id);
  });

  it("gives each person their own flight link and the organizer the stay", async () => {
    const { app, code, tokens, plans } = await tripWithPlans();
    await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Daksh, body: { planId: plans[0]!.id } });

    const sam = (await (await call(app, "GET", `/trips/${code}/booking`, { token: tokens.Sam })).json()) as {
      chosen: { letter: string; dates: string };
      stayBooker: { name: string };
      stay: { guests: number; rooms: number; links: { booking: string; airbnb: string } };
      mine: { flight: { origin: string; url: string }; isStayBooker: boolean };
    };
    expect(sam.chosen).toMatchObject({ letter: "A", dates: "Thu Jan 28 – Mon Feb 1" });
    expect(sam.mine.flight.origin).toBe("EWR");
    expect(decodeURIComponent(sam.mine.flight.url)).toContain("Flights from EWR to LAS on 2027-01-28 through 2027-02-01");
    expect(sam.mine.isStayBooker).toBe(false);
    expect(sam.stayBooker.name).toBe("Daksh");
    expect(sam.stay).toMatchObject({ guests: 3, rooms: 2 });
    expect(sam.stay.links.booking).toContain("group_adults=3");

    // Without a token: the shared view, no personal part.
    const anon = (await (await call(app, "GET", `/trips/${code}/booking`)).json()) as { mine: unknown };
    expect(anon.mine).toBeNull();
  });

  it("tracks who has booked, with undo", async () => {
    const { app, code, tokens, ids, plans } = await tripWithPlans();
    expect((await call(app, "PUT", `/trips/${code}/me/booked/flight`, { token: tokens.Maya, body: { booked: true } })).status).toBe(422);
    await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Daksh, body: { planId: plans[0]!.id } });

    await call(app, "PUT", `/trips/${code}/me/booked/flight`, { token: tokens.Maya, body: { booked: true } });
    await call(app, "PUT", `/trips/${code}/me/booked/stay`, { token: tokens.Daksh, body: { booked: true } });
    expect((await call(app, "PUT", `/trips/${code}/me/booked/stay`, { token: tokens.Maya, body: { booked: true } })).status).toBe(403);
    expect((await call(app, "PUT", `/trips/${code}/me/booked/hotel`, { token: tokens.Maya, body: { booked: true } })).status).toBe(400);

    type Group = { group: { memberId: string; flightBooked: boolean; stayBooked?: boolean }[] };
    let view = (await (await call(app, "GET", `/trips/${code}/booking`)).json()) as Group;
    expect(view.group.find((g) => g.memberId === ids.Maya)?.flightBooked).toBe(true);
    expect(view.group.find((g) => g.memberId === ids.Sam)?.flightBooked).toBe(false);
    expect(view.group.find((g) => g.memberId === ids.Daksh)?.stayBooked).toBe(true);

    await call(app, "PUT", `/trips/${code}/me/booked/flight`, { token: tokens.Maya, body: { booked: false } });
    view = (await (await call(app, "GET", `/trips/${code}/booking`)).json()) as Group;
    expect(view.group.find((g) => g.memberId === ids.Maya)?.flightBooked).toBe(false);
  });

  it("unlocks the plan when the organizer gets new plans", async () => {
    const { app, code, tokens, plans } = await tripWithPlans();
    await call(app, "POST", `/trips/${code}/choice`, { token: tokens.Daksh, body: { planId: plans[0]!.id } });
    await call(app, "POST", `/trips/${code}/plans`, { token: tokens.Daksh });
    const view = (await (await call(app, "GET", `/trips/${code}/booking`)).json()) as { chosen: unknown };
    expect(view.chosen).toBeNull();
  });
});

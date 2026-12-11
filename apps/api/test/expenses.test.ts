import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { MockProvider } from "@tragent/agent";
import { createTestDb } from "@tragent/db/testing";
import { DEFAULT_LIMITS, type Limits } from "../src/limits.js";
import { PostgresStore, type Db } from "../src/pgStore.js";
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
  oldDb = await createTestDb({ through: "0002" });
}, 60_000);

const stores: [string, () => Store][] = [
  ["memory", () => new MemoryStore()],
  ["postgres", () => new PostgresStore(pgliteDb(fullDb))],
  ["postgres set up before 0003", () => new PostgresStore(pgliteDb(oldDb))],
];

interface ExpensesView {
  expenses: { id: string; description: string; formatted: string; payer: { name: string }; addedBy: { name: string } | null; shares: { name: string; formatted: string }[]; canDelete: boolean }[];
  payments: { id: string; from: { name: string }; to: { name: string }; formatted: string; canDelete: boolean }[];
}
interface BalancesView {
  totalFormatted: string;
  me: { formatted: string; owes: boolean; even: boolean };
  balances: { name: string; amount: number; formatted: string; owes: boolean }[];
  transfers: { fromName: string; toName: string; formatted: string; involvesMe: boolean }[];
}

describe.each(stores)("expenses and paybacks (%s)", (_label, makeStore) => {
  type App = ReturnType<typeof createApp>;
  const call = (app: App, method: string, path: string, opts: { token?: string; body?: unknown } = {}) =>
    app.request(path, {
      method,
      headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });

  async function trip() {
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
    const t: Record<string, string> = { Daksh: created.token };
    const id: Record<string, string> = { Daksh: created.memberId };
    for (const name of ["Maya", "Sam"]) {
      const j = (await (await call(app, "POST", `/trips/${code}/members`, { body: { name } })).json()) as { token: string; memberId: string };
      t[name] = j.token;
      id[name] = j.memberId;
    }
    return { app, code, t, id };
  }

  it("keeps expenses to people on the trip", async () => {
    const { app, code } = await trip();
    expect((await call(app, "GET", `/trips/${code}/expenses`)).status).toBe(401);
    expect((await call(app, "GET", `/trips/${code}/balances`)).status).toBe(401);
  });

  it("splits, lists newest first, and nets everyone out", async () => {
    const { app, code, t, id } = await trip();
    // Maya pays the $900 villa for all three; Sam pays $60 dinner for him and Daksh.
    await call(app, "POST", `/trips/${code}/expenses`, { token: t.Maya, body: { description: "Villa deposit", amount: "900" } });
    await call(app, "POST", `/trips/${code}/expenses`, {
      token: t.Sam,
      body: { description: "Dinner", amount: "60", splitAmong: [id.Sam, id.Daksh] },
    });

    const list = (await (await call(app, "GET", `/trips/${code}/expenses`, { token: t.Daksh })).json()) as ExpensesView;
    expect(list.expenses.map((e) => e.description)).toEqual(["Dinner", "Villa deposit"]);
    expect(list.expenses[1]).toMatchObject({ formatted: "$900", payer: { name: "Maya" }, addedBy: { name: "Maya" } });
    expect(list.expenses[1]!.shares.map((s) => s.formatted)).toEqual(["$300", "$300", "$300"]);

    const b = (await (await call(app, "GET", `/trips/${code}/balances`, { token: t.Daksh })).json()) as BalancesView;
    expect(b.totalFormatted).toBe("$960");
    // Daksh: -300 villa, -30 dinner. Sam: -300 + 60 - 30. Maya: +600.
    expect(b.me).toMatchObject({ formatted: "$330", owes: true });
    expect(b.balances.find((x) => x.name === "Maya")).toMatchObject({ amount: 60000, owes: false });
    expect(b.balances.reduce((sum, x) => sum + x.amount, 0)).toBe(0);
    expect(b.transfers).toEqual([
      expect.objectContaining({ fromName: "Daksh", toName: "Maya", formatted: "$330", involvesMe: true }),
      expect.objectContaining({ fromName: "Sam", toName: "Maya", formatted: "$270", involvesMe: false }),
    ]);
  });

  it("counts paybacks and lets either person undo one", async () => {
    const { app, code, t, id } = await trip();
    await call(app, "POST", `/trips/${code}/expenses`, { token: t.Maya, body: { description: "Villa", amount: "900" } });
    const paid = await call(app, "POST", `/trips/${code}/payments`, { token: t.Sam, body: { toMemberId: id.Maya, amount: "300" } });
    expect(paid.status).toBe(201);

    let b = (await (await call(app, "GET", `/trips/${code}/balances`, { token: t.Sam })).json()) as BalancesView;
    expect(b.me).toMatchObject({ even: true });
    expect(b.transfers).toEqual([expect.objectContaining({ fromName: "Daksh", toName: "Maya", formatted: "$300" })]);

    const list = (await (await call(app, "GET", `/trips/${code}/expenses`, { token: t.Daksh })).json()) as ExpensesView;
    expect(list.payments[0]).toMatchObject({ from: { name: "Sam" }, to: { name: "Maya" }, formatted: "$300", canDelete: true });
    const payId = list.payments[0]!.id;
    // Maya (who received it) can undo it; it counts again.
    expect((await call(app, "DELETE", `/trips/${code}/payments/${payId}`, { token: t.Maya })).status).toBe(204);
    b = (await (await call(app, "GET", `/trips/${code}/balances`, { token: t.Sam })).json()) as BalancesView;
    expect(b.me).toMatchObject({ formatted: "$300", owes: true });
  });

  it("refuses paybacks to yourself, to strangers, or of nothing", async () => {
    const { app, code, t, id } = await trip();
    expect((await call(app, "POST", `/trips/${code}/payments`, { token: t.Sam, body: { toMemberId: id.Sam, amount: "5" } })).status).toBe(422);
    expect((await call(app, "POST", `/trips/${code}/payments`, { token: t.Sam, body: { toMemberId: "nobody", amount: "5" } })).status).toBe(404);
    expect((await call(app, "POST", `/trips/${code}/payments`, { token: t.Sam, body: { toMemberId: id.Maya, amount: "0" } })).status).toBe(422);
    expect((await call(app, "POST", `/trips/${code}/expenses`, { token: t.Sam, body: { description: "Free", amount: "0.00" } })).status).toBe(422);
  });

  it("lets the person who added or paid, or the organizer, delete an expense", async () => {
    const { app, code, t, id } = await trip();
    // Sam adds an expense that Maya paid.
    await call(app, "POST", `/trips/${code}/expenses`, { token: t.Sam, body: { payerId: id.Maya, description: "Taxi", amount: "45" } });
    await call(app, "POST", `/trips/${code}/expenses`, { token: t.Maya, body: { description: "Snacks", amount: "12" } });
    const forSam = (await (await call(app, "GET", `/trips/${code}/expenses`, { token: t.Sam })).json()) as ExpensesView;
    const snacks = forSam.expenses.find((e) => e.description === "Snacks")!;
    const taxi = forSam.expenses.find((e) => e.description === "Taxi")!;
    expect(snacks.canDelete).toBe(false);
    expect(taxi.canDelete).toBe(true);
    expect((await call(app, "DELETE", `/trips/${code}/expenses/${snacks.id}`, { token: t.Sam })).status).toBe(403);
    expect((await call(app, "DELETE", `/trips/${code}/expenses/${taxi.id}`, { token: t.Sam })).status).toBe(204);
    expect((await call(app, "DELETE", `/trips/${code}/expenses/${snacks.id}`, { token: t.Daksh })).status).toBe(204);
    const after = (await (await call(app, "GET", `/trips/${code}/expenses`, { token: t.Sam })).json()) as ExpensesView;
    expect(after.expenses).toEqual([]);
  });

  it("gives the person paying one-tap links to the person they owe", async () => {
    const { app, code, t, id } = await trip();
    await call(app, "POST", `/trips/${code}/expenses`, { token: t.Maya, body: { description: "Villa", amount: "900" } });
    expect((await call(app, "PUT", `/trips/${code}/me/pay-handles`, { token: t.Maya, body: { paypal: "maya r!" } })).status).toBe(400);
    const saved = await call(app, "PUT", `/trips/${code}/me/pay-handles`, { token: t.Maya, body: { venmo: "@maya-r", paypal: "paypal.me/MayaR" } });
    expect(await saved.json()).toEqual({ payHandles: { venmo: "maya-r", paypal: "MayaR" } });

    const me = (await (await call(app, "GET", `/trips/${code}/me`, { token: t.Maya })).json()) as { payHandles: object };
    expect(me.payHandles).toEqual({ venmo: "maya-r", paypal: "MayaR" });

    type WithLinks = { transfers: { fromName: string; payLinks?: { venmo?: string; paypal?: string; cashapp?: string } }[] };
    const forSam = (await (await call(app, "GET", `/trips/${code}/balances`, { token: t.Sam })).json()) as WithLinks;
    const samRow = forSam.transfers.find((x) => x.fromName === "Sam")!;
    expect(samRow.payLinks).toEqual({
      venmo: "https://venmo.com/maya-r?txn=pay&amount=300.00&note=Tragent%3A+Vegas",
      paypal: "https://paypal.me/MayaR/300.00USD",
    });
    // Nobody else gets links on Sam's row.
    const forDaksh = (await (await call(app, "GET", `/trips/${code}/balances`, { token: t.Daksh })).json()) as WithLinks;
    expect(forDaksh.transfers.find((x) => x.fromName === "Sam")!.payLinks).toBeUndefined();
    void id;
  });
});

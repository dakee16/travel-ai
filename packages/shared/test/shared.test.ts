import { describe, expect, it } from "vitest";
import {
  computeBalances,
  divideEvenly,
  formatClock,
  formatDateRange,
  formatDuration,
  formatMoney,
  fromDecimal,
  money,
  nightsBetween,
  simplifyDebts,
  splitEqually,
} from "../src/index.js";

describe("money", () => {
  it("splits a total so the parts add back up exactly", () => {
    const parts = divideEvenly(money(1000), 3);
    expect(parts.map((p) => p.amount)).toEqual([334, 333, 333]);
    expect(parts.reduce((t, p) => t + p.amount, 0)).toBe(1000);
  });

  it("handles negative totals", () => {
    const parts = divideEvenly(money(-7), 3);
    expect(parts.reduce((t, p) => t + p.amount, 0)).toBe(-7);
  });

  it("parses decimal strings from APIs", () => {
    expect(fromDecimal("799.00", "gbp")).toEqual({ amount: 79900, currency: "GBP" });
    expect(fromDecimal("12.345").amount).toBe(1235);
  });

  it("formats whole and part amounts", () => {
    expect(formatMoney(money(105000))).toBe("$1,050");
    expect(formatMoney(money(1250))).toBe("$12.50");
  });
});

describe("dates", () => {
  it("formats trip dates and clock times", () => {
    expect(formatDateRange("2027-03-18", "2027-03-22")).toBe("Thu Mar 18 – Mon Mar 22");
    expect(nightsBetween("2027-03-18", "2027-03-22")).toBe(4);
    expect(formatClock("2027-03-18T23:40")).toBe("11:40pm");
    expect(formatClock("2027-03-18T00:20")).toBe("12:20am");
    expect(formatClock("2027-03-18T12:05")).toBe("12:05pm");
    expect(formatDuration(95)).toBe("1 hour 35 minutes");
    expect(formatDuration(120)).toBe("2 hours");
  });
});

describe("settling up", () => {
  const everyone = ["alex", "maya", "sam", "leo", "jordan", "priya"];
  const expenses = [
    { id: "villa", payerId: "maya", amount: money(186000), shares: splitEqually(money(186000), everyone) },
    { id: "groceries", payerId: "alex", amount: money(24000), shares: splitEqually(money(24000), everyone) },
    { id: "catamaran", payerId: "jordan", amount: money(54000), shares: splitEqually(money(54000), everyone) },
  ];

  it("computes who is owed and who owes", () => {
    const balances = computeBalances(expenses, "USD");
    expect(balances.get("maya")).toBe(142000);
    expect(balances.get("jordan")).toBe(10000);
    expect(balances.get("alex")).toBe(-20000);
    expect(balances.get("sam")).toBe(-44000);
    expect([...balances.values()].reduce((t, v) => t + v, 0)).toBe(0);
  });

  it("settles everyone with at most n - 1 payments", () => {
    const transfers = simplifyDebts(computeBalances(expenses, "USD"), "USD");
    expect(transfers.length).toBeLessThanOrEqual(everyone.length - 1);
    expect(transfers).toContainEqual({ from: "alex", to: "jordan", amount: money(10000) });

    // Applying the transfers leaves every balance at zero.
    const after = computeBalances(expenses, "USD");
    for (const t of transfers) {
      after.set(t.from, after.get(t.from)! + t.amount.amount);
      after.set(t.to, after.get(t.to)! - t.amount.amount);
    }
    expect([...after.values()].every((v) => v === 0)).toBe(true);
  });

  it("refuses shares that don't add up", () => {
    const bad = [{ id: "x", payerId: "alex", amount: money(100), shares: [{ memberId: "maya", amount: money(50) }] }];
    expect(() => computeBalances(bad, "USD")).toThrow(/shares add up/);
  });
});

import { applyPayments as applyPaymentsForTest } from "../src/settle.js";

describe("paybacks already made", () => {
  it("move both people toward even and leave the rest alone", () => {
    const before = new Map([
      ["maya", 31000],
      ["sam", -31000],
      ["leo", 0],
    ]);
    const after = applyPaymentsForTest(before, [{ from: "sam", to: "maya", amount: { amount: 31000, currency: "USD" } }], "USD");
    expect(after.get("maya")).toBe(0);
    expect(after.get("sam")).toBe(0);
    expect(before.get("maya")).toBe(31000);
  });

  it("refuses other currencies", () => {
    expect(() => applyPaymentsForTest(new Map(), [{ from: "a", to: "b", amount: { amount: 1, currency: "EUR" } }], "USD")).toThrow(/EUR/);
  });
});

describe("finding home airports", async () => {
  const { findAirports } = await import("../src/airports.js");
  const codes = (s: string) => findAirports(s).map((a) => a.code);
  it("takes codes, cities and nicknames", () => {
    expect(codes("jfk")).toEqual(["JFK"]);
    expect(codes("Boston")).toEqual(["BOS"]);
    expect(codes("NYC")).toEqual(["JFK", "LGA", "EWR"]);
    expect(codes("chicago")).toEqual(["ORD", "MDW"]);
    expect(codes("OAK")).toEqual(["OAK"]);
    expect(codes("Atlantis")).toEqual([]);
  });
});

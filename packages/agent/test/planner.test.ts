import { describe, expect, it } from "vitest";
import type { PlanFacts } from "@tragent/shared";
import {
  MockProvider,
  PlanningError,
  TemplateWriter,
  checkPlanText,
  parsePlanTexts,
  planTrip,
  sampleTrip,
  type PlanWriter,
} from "../src/index.js";

const now = () => new Date("2026-12-10T12:00:00Z");

describe("planTrip on the sample Cancún trip", () => {
  it("picks the dates everyone can make", async () => {
    const result = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    expect(result.dateOption.id).toBe("d2");
    expect(result.dates).toBe("Thu Mar 18 – Mon Mar 22");
    expect(result.cannotMake).toEqual([]);
  });

  it("returns value, best fit and splurge, each with a different stay, cheapest first", async () => {
    const { plans } = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    expect(plans.map((p) => p.facts.role)).toEqual(["value", "best_fit", "splurge"]);
    expect(new Set(plans.map((p) => p.facts.stayName)).size).toBe(3);
    expect(plans.map((p) => p.facts.letter)).toEqual(["A", "B", "C"]);
  });

  it("finds a best fit that fits every budget by mixing flight times", async () => {
    const { plans } = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    const best = plans.find((p) => p.facts.role === "best_fit")!.facts;
    expect(best.stayName).toBe("Beachfront villa");
    expect(best.fitsEveryone).toBe(true);
    expect(best.mustHavesMissed).toEqual([]);
    // Sam flies the cheaper late flight to stay in budget; everyone else lands by day.
    expect(best.lateArrivals).toBe(1);
    expect(best.perPersonRange).toBe("$580–$680");
  });

  it("is honest about the splurge being over some budgets", async () => {
    const { plans } = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    const splurge = plans.find((p) => p.facts.role === "splurge")!;
    expect(splurge.facts.aboveBudgetCount).toBe(2);
    expect(splurge.tradeoff).toMatch(/above 2 people's budgets/i);
  });

  it("never gives the writer names, ids or budgets", async () => {
    let seen: PlanFacts[] = [];
    const spy: PlanWriter = {
      name: "model",
      async write(facts) {
        seen = facts;
        return new TemplateWriter().write(facts);
      },
    };
    await planTrip(sampleTrip(), { provider: new MockProvider(), writer: spy, now });
    const sent = JSON.stringify(seen);
    expect(sent).not.toMatch(/budget"\s*:/);
    for (const name of ["Alex", "Maya", "Sam", "Leo", "Jordan", "Priya", "alex", "priya"]) {
      expect(sent).not.toMatch(new RegExp(`\\b${name}\\b`));
    }
  });

  it("throws away model text that invents a price and uses the template instead", async () => {
    const liar: PlanWriter = {
      name: "model",
      async write(facts) {
        return Object.fromEntries(facts.map((f) => [f.letter, { why: "Only $99 per person!", tradeoff: "None." }]));
      },
    };
    const result = await planTrip(sampleTrip(), { provider: new MockProvider(), writer: liar, now });
    expect(result.plans.every((p) => p.writtenBy === "template")).toBe(true);
    expect(result.plans[0]!.why).not.toContain("$99");
    expect(result.warnings.some((w) => w.includes("rejected"))).toBe(true);
  });

  it("keeps good model text", async () => {
    const honest: PlanWriter = {
      name: "model",
      async write(facts) {
        return Object.fromEntries(
          facts.map((f) => [f.letter, { why: `Just ${f.perPerson} each.`, tradeoff: `${f.nights} nights only.` }]),
        );
      },
    };
    const result = await planTrip(sampleTrip(), { provider: new MockProvider(), writer: honest, now });
    expect(result.plans.every((p) => p.writtenBy === "model")).toBe(true);
  });

  it("falls back to plain text when the writer crashes", async () => {
    const broken: PlanWriter = {
      name: "model",
      async write() {
        throw new Error("rate limited");
      },
    };
    const result = await planTrip(sampleTrip(), { provider: new MockProvider(), writer: broken, now });
    expect(result.plans).toHaveLength(3);
    expect(result.warnings[0]).toMatch(/rate limited/);
  });

  it("plans for the people who answered and names who is missing", async () => {
    const trip = sampleTrip();
    trip.members[5] = { id: "priya", name: "Priya", role: "member" };
    const result = await planTrip(trip, { provider: new MockProvider(), now });
    expect(result.warnings[0]).toMatch(/Still waiting on Priya/);
    expect(result.plans[0]!.facts.groupSize).toBe(5);
  });

  it("explains when nobody has answered", async () => {
    const trip = sampleTrip();
    trip.members = trip.members.map(({ constraints: _c, ...m }) => m);
    await expect(planTrip(trip, { provider: new MockProvider(), now })).rejects.toBeInstanceOf(PlanningError);
  });
});

describe("checker and parser", () => {
  it("flags numbers that aren't in the facts", async () => {
    const { plans } = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    const facts = plans[0]!.facts;
    expect(checkPlanText({ why: `Only ${facts.perPerson} each.`, tradeoff: "Lands late." }, facts)).toEqual([]);
    expect(checkPlanText({ why: "Only $1 each.", tradeoff: "Fine." }, facts)).toHaveLength(1);
  });

  it("reads JSON even with extra words around it", () => {
    const parsed = parsePlanTexts('Here you go:\n{"A": {"why": "x", "tradeoff": "y"}}\nThanks');
    expect(parsed.A).toEqual({ why: "x", tradeoff: "y" });
  });
});

import {
  type MustHave,
  type PlanFacts,
  type PlanFlightFact,
  ROLE_TEXT,
  formatClock,
  formatDateRange,
  formatDuration,
  formatMoney,
  money,
  roundToWhole,
} from "@tragent/shared";
import type { PickedPlan } from "./select.js";

const LETTERS = ["A", "B", "C", "D", "E"];

const AMENITY_WORDS: Record<string, string> = {
  beach: "on the beach",
  pool: "pool",
  nightlife: "near nightlife",
  quiet: "quiet area",
  kitchen: "full kitchen",
  meals: "meals included",
  restaurant: "restaurant on site",
};

const MUST_HAVE_WORDS: Record<MustHave, string> = {
  beach: "beach",
  pool: "pool",
  nightlife: "nightlife",
  quiet: "quiet nights",
  own_bed: "own bed",
  nonstop: "nonstop flights",
};

/**
 * Turns the engine's private numbers into the only facts the writer may use.
 * No names, no member ids, no budgets: just counts and computed prices.
 */
export function buildFacts(picks: PickedPlan[]): PlanFacts[] {
  const cheapest = Math.min(...picks.map((p) => roundToWhole(money(p.evaluation.perPersonAvg)).amount));

  return picks.map((pick, i) => {
    const e = pick.evaluation;
    const cur = (amount: number) => formatMoney(roundToWhole(money(amount, e.currency)));
    const perPerson = roundToWhole(money(e.perPersonAvg, e.currency));
    const min = cur(e.perPersonMin);
    const max = cur(e.perPersonMax);

    const flights: PlanFlightFact[] = Object.entries(e.candidate.flightsByOrigin)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([origin, f]) => ({
        origin,
        travelers: e.members.filter((m) => m.origin === origin).length,
        depart: formatClock(f.outbound.departAt),
        arrive: formatClock(f.outbound.arriveAt),
        nonstop: f.outbound.stops === 0 && f.inbound.stops === 0,
        price: formatMoney(roundToWhole(f.pricePerPerson)),
        carrier: f.outbound.carrier,
      }));

    const missedCounts = new Map<MustHave, number>();
    for (const m of e.members) for (const miss of m.missed) missedCounts.set(miss, (missedCounts.get(miss) ?? 0) + 1);
    const mustHavesMissed = [...missedCounts].map(
      ([m, n]) => `${MUST_HAVE_WORDS[m]} for ${n} ${n === 1 ? "person" : "people"}`,
    );

    const stay = e.candidate.stay;
    const highlights = [
      `${stay.bedrooms} bedrooms`,
      ...stay.amenities.map((a) => AMENITY_WORDS[a]).filter((w): w is string => Boolean(w)),
    ];
    const extra = perPerson.amount - cheapest;

    return {
      letter: LETTERS[i] ?? String(i + 1),
      role: pick.role,
      roleText: ROLE_TEXT[pick.role],
      stayName: stay.name,
      stayArea: stay.area,
      nights: e.nights,
      dates: formatDateRange(e.candidate.option.start, e.candidate.option.end),
      perPerson: formatMoney(perPerson),
      perPersonRange: min === max ? null : `${min}–${max}`,
      allInEstimate: `about ${cur(e.allInAvg)}`,
      groupSize: e.groupSize,
      fitsEveryone: e.aboveBudgetCount === 0,
      aboveBudgetCount: e.aboveBudgetCount,
      arrivalSpread: formatDuration(e.arrivalSpreadMinutes),
      latestArrival: formatClock(e.latestArrival),
      lateArrivals: e.lateArrivals,
      flights,
      stayHighlights: highlights,
      mustHavesMissed,
      moreThanCheapest: extra > 0 ? formatMoney(money(extra, e.currency)) : null,
    };
  });
}

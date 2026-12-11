import type { Money } from "./money.js";

export type PlanRole = "value" | "best_fit" | "splurge" | "alternative";

export const ROLE_TEXT: Record<PlanRole, string> = {
  value: "Best value",
  best_fit: "Best fit",
  splurge: "Splurge",
  alternative: "Another option",
};

export interface PlanFlightFact {
  origin: string;
  travelers: number;
  depart: string;
  arrive: string;
  nonstop: boolean;
  price: string;
  carrier: string;
}

/**
 * Everything the writer (Claude or the template) is allowed to say about a plan.
 * Every number here was computed by code. It holds no names and no budgets.
 */
export interface PlanFacts {
  letter: string;
  role: PlanRole;
  roleText: string;
  stayName: string;
  stayArea: string;
  nights: number;
  dates: string;
  perPerson: string;
  perPersonRange: string | null;
  allInEstimate: string;
  groupSize: number;
  fitsEveryone: boolean;
  aboveBudgetCount: number;
  arrivalSpread: string;
  latestArrival: string;
  lateArrivals: number;
  flights: PlanFlightFact[];
  stayHighlights: string[];
  mustHavesMissed: string[];
  moreThanCheapest: string | null;
}

export interface PublicPlan {
  id: string;
  facts: PlanFacts;
  why: string;
  tradeoff: string;
  writtenBy: "model" | "template";
  /** Average flights + stay per person, in minor units (the number behind facts.perPerson). */
  perPerson: Money;
  links: {
    stay?: string;
    flights: Record<string, string | undefined>;
  };
  pricesCheckedAt: string;
}

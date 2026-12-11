import type { PlanRole } from "@tragent/shared";
import type { Evaluation } from "./evaluate.js";

export interface PickedPlan {
  role: PlanRole;
  evaluation: Evaluation;
}

const bestFitOrder = (a: Evaluation, b: Evaluation) =>
  b.fitsCount - a.fitsCount ||
  b.mustHaveScore - a.mustHaveScore ||
  a.lateArrivals - b.lateArrivals ||
  a.arrivalSpreadMinutes - b.arrivalSpreadMinutes ||
  a.perPersonAvg - b.perPersonAvg;

const priceOrder = (a: Evaluation, b: Evaluation) =>
  a.perPersonAvg - b.perPersonAvg || b.fitsCount - a.fitsCount || a.lateArrivals - b.lateArrivals;

const splurgeOrder = (a: Evaluation, b: Evaluation) =>
  (b.candidate.stay.rating ?? 0) - (a.candidate.stay.rating ?? 0) ||
  b.fitsCount - a.fitsCount ||
  b.mustHaveScore - a.mustHaveScore ||
  a.lateArrivals - b.lateArrivals ||
  a.perPersonAvg - b.perPersonAvg;

/**
 * Up to 3 plans, each with a different stay:
 * the best fit for the group, the cheapest other stay, and the highest-rated remaining stay.
 * Returned cheapest first.
 */
export function pickPlans(evaluations: Evaluation[]): PickedPlan[] {
  const bestFit = [...evaluations].sort(bestFitOrder)[0];
  if (!bestFit) return [];

  const notStays = (ids: string[]) => (e: Evaluation) => !ids.includes(e.candidate.stay.id);
  const others = evaluations.filter(notStays([bestFit.candidate.stay.id]));
  const cheaper = [...others].sort(priceOrder)[0];
  const rest = cheaper ? others.filter(notStays([cheaper.candidate.stay.id])) : [];
  const fancier = [...rest].sort(splurgeOrder)[0];

  const picks: PickedPlan[] = [{ role: "best_fit", evaluation: bestFit }];
  if (cheaper) {
    picks.push({ role: cheaper.perPersonAvg < bestFit.perPersonAvg ? "value" : "alternative", evaluation: cheaper });
  }
  if (fancier) {
    picks.push({ role: fancier.perPersonAvg > bestFit.perPersonAvg ? "splurge" : "alternative", evaluation: fancier });
  }
  return picks.sort((a, b) => a.evaluation.perPersonAvg - b.evaluation.perPersonAvg);
}

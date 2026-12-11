import type { DateOption, Traveler, Trip } from "@tragent/shared";

export class PlanningError extends Error {
  override name = "PlanningError";
}

/** The date option the most people can make; earliest wins a tie. */
export function chooseDateOption(
  trip: Trip,
  travelers: Traveler[],
): { option: DateOption; canGo: Traveler[]; cannotMake: Traveler[] } {
  const scored = trip.dateOptions
    .map((option) => ({ option, yes: travelers.filter((t) => t.constraints.dateOptionIds.includes(option.id)) }))
    .sort((a, b) => b.yes.length - a.yes.length || a.option.start.localeCompare(b.option.start));

  const best = scored[0];
  if (!best || best.yes.length === 0) {
    throw new PlanningError("Nobody picked any of the trip's date options yet.");
  }
  return {
    option: best.option,
    canGo: best.yes,
    cannotMake: travelers.filter((t) => !best.yes.includes(t)),
  };
}

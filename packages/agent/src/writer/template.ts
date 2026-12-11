import type { PlanFacts } from "@tragent/shared";
import type { PlanText, PlanWriter } from "./types.js";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const people = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Plain, predictable text built only from the facts. Used without an API key, and as the fallback. */
export function templateText(f: PlanFacts): PlanText {
  let why: string;
  if (f.role === "value") {
    why = `The cheapest plan, at ${f.perPerson} per person for flights and stay${f.fitsEveryone ? ", and it fits everyone's budget" : ""}.`;
  } else if (f.role === "splurge") {
    why = `The most comfortable stay: ${f.stayHighlights.slice(0, 3).join(", ")}.`;
  } else if (f.fitsEveryone) {
    why =
      f.lateArrivals === 0
        ? `Fits everyone's budget, and everyone lands within ${f.arrivalSpread} of each other.`
        : `Fits everyone's budget and covers the most must-haves.`;
  } else {
    why = `Fits ${f.groupSize - f.aboveBudgetCount} of ${f.groupSize} budgets with the fewest trade-offs.`;
  }

  const parts: string[] = [];
  if (f.aboveBudgetCount > 0) {
    parts.push(`above ${people(f.aboveBudgetCount, "person's budget", "people's budgets")}`);
  }
  if (f.lateArrivals > 0) {
    parts.push(`${people(f.lateArrivals, "person lands", "people land")} late (latest ${f.latestArrival})`);
  }
  if (f.mustHavesMissed.length > 0) parts.push(`no ${f.mustHavesMissed.join(", no ")}`);
  if (f.moreThanCheapest) parts.push(`${f.moreThanCheapest} more per person than the cheapest plan`);

  return { why, tradeoff: parts.length ? `${capitalize(parts.join("; "))}.` : "No big trade-offs." };
}

export class TemplateWriter implements PlanWriter {
  readonly name = "template" as const;

  async write(facts: PlanFacts[]): Promise<Record<string, PlanText>> {
    return Object.fromEntries(facts.map((f) => [f.letter, templateText(f)]));
  }
}

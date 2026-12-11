import type { PlanFacts } from "@tragent/shared";
import type { PlanText } from "./types.js";

const MONEY = /\$\s?\d[\d,]*(?:\.\d+)?/g;
const TIME = /\b\d{1,2}:\d{2}\s?(?:am|pm)\b/gi;
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

interface Tokens {
  money: Set<string>;
  times: Set<string>;
  numbers: Set<string>;
}

function tokens(text: string): Tokens {
  const money = new Set((text.match(MONEY) ?? []).map((m) => m.replace(/[\s,]/g, "")));
  const times = new Set((text.match(TIME) ?? []).map((t) => t.replace(/\s/g, "").toLowerCase()));
  const rest = text.replace(MONEY, " ").replace(TIME, " ");
  const numbers = new Set((rest.match(NUMBER) ?? []).map((n) => n.replace(/,/g, "")));
  return { money, times, numbers };
}

/**
 * Every price, time and number in the written text has to appear in that
 * plan's facts: prices against prices, times against times. This is what
 * stops the model from inventing a fare, an arrival time or a count.
 * Returns a list of problems; empty means the text is safe to show.
 */
export function checkPlanText(text: PlanText, facts: PlanFacts): string[] {
  const factText = JSON.stringify(facts);
  const allowed = tokens(factText);
  const allNumbersInFacts = new Set((factText.match(NUMBER) ?? []).map((n) => n.replace(/,/g, "")));
  const problems: string[] = [];

  for (const [field, value] of Object.entries(text) as [keyof PlanText, string][]) {
    if (!value || !value.trim()) {
      problems.push(`${field} is empty`);
      continue;
    }
    if (value.length > 220) problems.push(`${field} is too long`);
    const found = tokens(value);
    for (const m of found.money) if (!allowed.money.has(m)) problems.push(`${field} mentions ${m}, which isn't a price in the facts`);
    for (const t of found.times) if (!allowed.times.has(t)) problems.push(`${field} mentions ${t}, which isn't a time in the facts`);
    for (const n of found.numbers) if (!allNumbersInFacts.has(n)) problems.push(`${field} mentions ${n}, which isn't in the facts`);
  }
  return problems;
}

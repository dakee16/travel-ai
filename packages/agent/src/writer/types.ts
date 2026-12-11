import type { PlanFacts } from "@tragent/shared";

export interface PlanText {
  why: string;
  tradeoff: string;
}

/** Writes each plan's "why" and "trade-off" lines, keyed by plan letter. */
export interface PlanWriter {
  readonly name: "model" | "template";
  write(facts: PlanFacts[]): Promise<Record<string, PlanText>>;
}

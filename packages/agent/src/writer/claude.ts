import Anthropic from "@anthropic-ai/sdk";
import type { PlanFacts } from "@iko/shared";
import { z } from "zod";
import type { PlanText, PlanWriter } from "./types.js";

const SYSTEM = `You write two short lines for each group-trip plan: "why" (why a group would pick it) and "tradeoff" (what they give up).

Rules:
- Use only the facts you are given. Every number you write must appear in that plan's facts, written the same way.
- Never guess a price, time, date or count. If a fact isn't there, leave it out.
- You don't know anyone's budget. You may say a plan fits everyone's budget, or is above N people's budgets, only when the facts say so.
- One sentence each, under 20 words, plain friendly English. No emoji.
- Reply with JSON only, keyed by plan letter: {"A": {"why": "...", "tradeoff": "..."}, ...}`;

const responseSchema = z.record(z.object({ why: z.string(), tradeoff: z.string() }));

export function parsePlanTexts(raw: string): Record<string, PlanText> {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("The model did not return JSON");
  return responseSchema.parse(JSON.parse(raw.slice(start, end + 1)));
}

/** Claude writes the lines; the checker in planTrip still verifies every number. */
export class ClaudeWriter implements PlanWriter {
  readonly name = "model" as const;

  constructor(
    private readonly client: Anthropic,
    private readonly model: string = process.env.IKO_MODEL_PLANNER ?? process.env.TRAGENT_MODEL_PLANNER ?? "claude-sonnet-5-5",
  ) {}

  async write(facts: PlanFacts[]): Promise<Record<string, PlanText>> {
    const message = await this.client.messages.create({
      model: this.model,
      max_tokens: 1200,
      system: SYSTEM,
      messages: [{ role: "user", content: JSON.stringify({ plans: facts }) }],
    });
    const text = message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
    return parsePlanTexts(text);
  }
}

export function createClaudeWriter(apiKey = process.env.ANTHROPIC_API_KEY): ClaudeWriter | undefined {
  return apiKey ? new ClaudeWriter(new Anthropic({ apiKey })) : undefined;
}

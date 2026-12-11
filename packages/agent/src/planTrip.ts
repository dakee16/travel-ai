import { randomUUID } from "node:crypto";
import {
  type DateOption,
  type FlightOffer,
  type PlanFacts,
  type PublicPlan,
  type Trip,
  formatDateRange,
  isTraveler,
} from "@tragent/shared";
import { buildCandidates } from "./engine/candidates.js";
import { PlanningError, chooseDateOption } from "./engine/dates.js";
import { evaluate } from "./engine/evaluate.js";
import { buildFacts } from "./engine/facts.js";
import { pickPlans } from "./engine/select.js";
import type { TravelProvider } from "./providers/types.js";
import { checkPlanText } from "./writer/checker.js";
import { TemplateWriter, templateText } from "./writer/template.js";
import type { PlanText, PlanWriter } from "./writer/types.js";

export interface PlanTripDeps {
  provider: TravelProvider;
  writer?: PlanWriter;
  now?: () => Date;
}

export interface PlanTripResult {
  dateOption: DateOption;
  dates: string;
  /** Names of people who answered but can't make the chosen dates. */
  cannotMake: string[];
  plans: PublicPlan[];
  /** Plain-language notes for the organizer (who hasn't answered, fallbacks used). */
  warnings: string[];
  provider: string;
  /** Where the chosen plans' prices came from, e.g. flights ["duffel_test"], stays ["sample"]. */
  sources: { flights: string[]; stays: string[] };
}

async function writeSafely(
  facts: PlanFacts[],
  writer: PlanWriter,
  warnings: string[],
): Promise<{ text: PlanText; writtenBy: "model" | "template" }[]> {
  let written: Record<string, PlanText> = {};
  try {
    written = await writer.write(facts);
  } catch (err) {
    warnings.push(`The writer failed (${(err as Error).message}), so plans use plain text.`);
  }

  return facts.map((f) => {
    const candidate = written[f.letter];
    const problems = candidate ? checkPlanText(candidate, f) : ["no text for this plan"];
    if (candidate && problems.length === 0) return { text: candidate, writtenBy: writer.name };
    if (writer.name === "model") {
      warnings.push(`Plan ${f.letter}: the model's text was rejected (${problems.join("; ")}), so it uses plain text.`);
    }
    return { text: templateText(f), writtenBy: "template" as const };
  });
}

/**
 * The core of Tragent: everyone's dates, private budgets and must-haves in,
 * up to 3 explained plans out. Code finds and prices every option; the writer
 * only explains them, and its text is checked against the computed facts.
 */
export async function planTrip(trip: Trip, deps: PlanTripDeps): Promise<PlanTripResult> {
  const warnings: string[] = [];
  const travelers = trip.members.filter(isTraveler);
  const waiting = trip.members.filter((m) => !isTraveler(m));
  if (travelers.length === 0) throw new PlanningError("Nobody has added their dates and budget yet.");
  if (waiting.length > 0) {
    warnings.push(
      `Still waiting on ${waiting.map((m) => m.name).join(", ")}; these plans cover the ${travelers.length} who answered.`,
    );
  }

  const { option, canGo, cannotMake } = chooseDateOption(trip, travelers);
  const dates = formatDateRange(option.start, option.end);
  if (cannotMake.length > 0) {
    warnings.push(`${cannotMake.map((t) => t.name).join(", ")} can't make ${dates}, the dates most people picked.`);
  }

  // Search flights from every home airport, and stays for the whole group.
  const origins = [...new Set(canGo.map((t) => t.constraints.origin))].sort();
  const flightsByOrigin: Record<string, FlightOffer[]> = {};
  await Promise.all(
    origins.map(async (origin) => {
      const offers = await deps.provider.searchFlights({
        origin,
        destination: trip.destination.airport,
        departDate: option.start,
        returnDate: option.end,
        passengers: canGo.filter((t) => t.constraints.origin === origin).length,
      });
      flightsByOrigin[origin] = offers.filter((o) => o.pricePerPerson.currency === trip.currency);
    }),
  );
  const noFlights = origins.filter((o) => !flightsByOrigin[o]?.length);
  if (noFlights.length > 0) {
    throw new PlanningError(`No flights found from ${noFlights.join(", ")} for ${dates}.`);
  }

  const stays = (
    await deps.provider.searchStays({
      latitude: trip.destination.latitude,
      longitude: trip.destination.longitude,
      radiusKm: trip.destination.searchRadiusKm,
      checkIn: option.start,
      checkOut: option.end,
      guests: canGo.length,
      rooms: Math.ceil(canGo.length / 2),
    })
  ).filter((s) => s.totalPrice.currency === trip.currency);

  const candidates = buildCandidates(trip, canGo, option, flightsByOrigin, stays);
  if (candidates.length === 0) {
    throw new PlanningError(`No stay sleeps all ${canGo.length} of you for ${dates}.`);
  }

  const picks = pickPlans(candidates.map((c) => evaluate(trip, canGo, c)));
  const facts = buildFacts(picks);
  const texts = await writeSafely(facts, deps.writer ?? new TemplateWriter(), warnings);
  const checkedAt = (deps.now?.() ?? new Date()).toISOString();

  const plans: PublicPlan[] = picks.map((pick, i) => {
    const c = pick.evaluation.candidate;
    return {
      id: randomUUID(),
      facts: facts[i]!,
      why: texts[i]!.text.why,
      tradeoff: texts[i]!.text.tradeoff,
      writtenBy: texts[i]!.writtenBy,
      perPerson: { amount: pick.evaluation.perPersonAvg, currency: trip.currency },
      links: {
        stay: c.stay.bookingUrl,
        flights: Object.fromEntries(Object.entries(c.flightsByOrigin).map(([o, f]) => [o, f.bookingUrl])),
      },
      pricesCheckedAt: checkedAt,
    };
  });

  return {
    dateOption: option,
    dates,
    cannotMake: cannotMake.map((t) => t.name),
    plans,
    warnings,
    provider: deps.provider.name,
    sources: {
      flights: [...new Set(picks.flatMap((p) => Object.values(p.evaluation.candidate.flightsByOrigin).map((f) => f.provider)))].sort(),
      stays: [...new Set(picks.map((p) => p.evaluation.candidate.stay.provider))].sort(),
    },
  };
}

import { type DateOption, type FlightOffer, type StayOffer, type Traveler, type Trip, nightsBetween } from "@tragent/shared";
import { extrasPerPerson, isDaytimeArrival } from "./costs.js";

/**
 * How flights are picked for each home airport:
 * - cheapest: lowest fare, whatever time it lands
 * - daytime: cheapest nonstop that lands 9am–8pm
 * - fit_aware: daytime, unless it pushes someone over budget who would fit on the cheapest fare
 */
export type FlightStrategy = "cheapest" | "daytime" | "fit_aware";
const STRATEGIES: FlightStrategy[] = ["cheapest", "daytime", "fit_aware"];

export interface Candidate {
  key: string;
  option: DateOption;
  stay: StayOffer;
  strategy: FlightStrategy;
  flightsByOrigin: Record<string, FlightOffer>;
}

const byPrice = (a: FlightOffer, b: FlightOffer) =>
  a.pricePerPerson.amount - b.pricePerPerson.amount || a.id.localeCompare(b.id);

export function cheapestFlight(offers: FlightOffer[]): FlightOffer | undefined {
  return [...offers].sort(byPrice)[0];
}

export function daytimeFlight(offers: FlightOffer[]): FlightOffer | undefined {
  const sorted = [...offers].sort(byPrice);
  return (
    sorted.find((o) => isDaytimeArrival(o.outbound.arriveAt) && o.outbound.stops === 0) ??
    sorted.find((o) => isDaytimeArrival(o.outbound.arriveAt)) ??
    sorted[0]
  );
}

function fitAwareFlight(
  offers: FlightOffer[],
  fromHere: Traveler[],
  stayShare: number,
  extras: number,
): FlightOffer | undefined {
  const cheap = cheapestFlight(offers);
  const day = daytimeFlight(offers);
  if (!cheap || !day) return cheap ?? day;
  const fitsWith = (f: FlightOffer) =>
    fromHere.filter((t) => f.pricePerPerson.amount + stayShare + extras <= t.constraints.budget.amount).length;
  return fitsWith(day) >= fitsWith(cheap) ? day : cheap;
}

/** Every stay that sleeps the group, paired with each way of choosing flights. Duplicates are dropped. */
export function buildCandidates(
  trip: Trip,
  travelers: Traveler[],
  option: DateOption,
  flightsByOrigin: Record<string, FlightOffer[]>,
  stays: StayOffer[],
): Candidate[] {
  const groupSize = travelers.length;
  const nights = nightsBetween(option.start, option.end);
  const candidates = new Map<string, Candidate>();

  for (const stay of stays.filter((s) => s.sleeps >= groupSize)) {
    const stayShare = Math.ceil(stay.totalPrice.amount / groupSize);
    const extras = extrasPerPerson(trip, stay, nights).amount;

    for (const strategy of STRATEGIES) {
      const chosen: Record<string, FlightOffer> = {};
      let complete = true;
      for (const [origin, offers] of Object.entries(flightsByOrigin)) {
        const fromHere = travelers.filter((t) => t.constraints.origin === origin);
        const pick =
          strategy === "cheapest"
            ? cheapestFlight(offers)
            : strategy === "daytime"
              ? daytimeFlight(offers)
              : fitAwareFlight(offers, fromHere, stayShare, extras);
        if (!pick) {
          complete = false;
          break;
        }
        chosen[origin] = pick;
      }
      if (!complete) continue;
      const key = [stay.id, ...Object.keys(chosen).sort().map((o) => chosen[o]!.id)].join("|");
      if (!candidates.has(key)) candidates.set(key, { key, option, stay, strategy, flightsByOrigin: chosen });
    }
  }
  return [...candidates.values()];
}

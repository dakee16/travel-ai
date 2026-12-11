import {
  type FlightOffer,
  type MustHave,
  type Traveler,
  type Trip,
  divideEvenly,
  localMinutes,
  nightsBetween,
} from "@tragent/shared";
import type { Candidate } from "./candidates.js";
import { extrasPerPerson, isLateArrival, missedMustHaves } from "./costs.js";

/** One person's numbers for one candidate. Private: never leaves the engine. */
export interface MemberResult {
  memberId: string;
  origin: string;
  flight: FlightOffer;
  flightsPlusStay: number;
  allIn: number;
  fits: boolean;
  missed: MustHave[];
}

export interface Evaluation {
  candidate: Candidate;
  currency: string;
  groupSize: number;
  nights: number;
  members: MemberResult[];
  fitsCount: number;
  aboveBudgetCount: number;
  perPersonAvg: number;
  perPersonMin: number;
  perPersonMax: number;
  allInAvg: number;
  arrivalSpreadMinutes: number;
  latestArrival: string;
  lateArrivals: number;
  /** Share of everyone's must-haves that this plan meets, 0 to 1. */
  mustHaveScore: number;
}

export function evaluate(trip: Trip, travelers: Traveler[], candidate: Candidate): Evaluation {
  const { stay, option } = candidate;
  const groupSize = travelers.length;
  const nights = nightsBetween(option.start, option.end);
  const shares = divideEvenly(stay.totalPrice, groupSize);
  const extras = extrasPerPerson(trip, stay, nights).amount;
  const ordered = [...travelers].sort((a, b) => a.id.localeCompare(b.id));

  const members: MemberResult[] = ordered.map((t, i) => {
    const flight = candidate.flightsByOrigin[t.constraints.origin];
    if (!flight) throw new Error(`No flight chosen for ${t.constraints.origin}`);
    const flightsPlusStay = flight.pricePerPerson.amount + shares[i]!.amount;
    const allIn = flightsPlusStay + extras;
    return {
      memberId: t.id,
      origin: t.constraints.origin,
      flight,
      flightsPlusStay,
      allIn,
      fits: allIn <= t.constraints.budget.amount,
      missed: missedMustHaves(t.constraints.mustHaves, stay, flight, groupSize),
    };
  });

  const prices = members.map((m) => m.flightsPlusStay);
  const arrivals = members.map((m) => m.flight.outbound.arriveAt);
  const arrivalMinutes = arrivals.map(localMinutes);
  const latestIndex = arrivalMinutes.indexOf(Math.max(...arrivalMinutes));
  const requested = ordered.reduce((t, m) => t + m.constraints.mustHaves.length, 0);
  const missed = members.reduce((t, m) => t + m.missed.length, 0);
  const fitsCount = members.filter((m) => m.fits).length;

  return {
    candidate,
    currency: trip.currency,
    groupSize,
    nights,
    members,
    fitsCount,
    aboveBudgetCount: groupSize - fitsCount,
    perPersonAvg: Math.round(prices.reduce((a, b) => a + b, 0) / groupSize),
    perPersonMin: Math.min(...prices),
    perPersonMax: Math.max(...prices),
    allInAvg: Math.round(members.reduce((t, m) => t + m.allIn, 0) / groupSize),
    arrivalSpreadMinutes: Math.max(...arrivalMinutes) - Math.min(...arrivalMinutes),
    latestArrival: arrivals[latestIndex]!,
    lateArrivals: arrivals.filter(isLateArrival).length,
    mustHaveScore: requested === 0 ? 1 : 1 - missed / requested,
  };
}

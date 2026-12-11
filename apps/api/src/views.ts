import type { PlanTripResult } from "@tragent/agent";
import { type Member, type Trip, formatDateRange } from "@tragent/shared";
import { flightSearchUrl, staySearchUrls } from "./booking.js";
import type { BookingKind, Choice } from "./store.js";

/** What anyone with the link may see: no budgets, no must-haves, no airports. */
export function publicTrip(trip: Trip) {
  return {
    id: trip.id,
    code: trip.code,
    title: trip.title,
    kind: trip.kind,
    currency: trip.currency,
    destination: { name: trip.destination.name, airport: trip.destination.airport },
    dateOptions: trip.dateOptions.map((d) => ({ ...d, label: formatDateRange(d.start, d.end) })),
    members: trip.members.map((m) => ({ id: m.id, name: m.name, role: m.role, hasAnswered: Boolean(m.constraints) })),
  };
}

export const nameOf = (trip: Trip) => (id: string) => trip.members.find((m) => m.id === id)?.name ?? "Someone";

/** The organizer, or one of the people involved, can change or delete something. */
export function canChange(trip: Trip, me: Member, involved: (string | undefined)[]) {
  return me.role === "organizer" || involved.includes(me.id);
}

/** Plans plus the vote count for each and the plan the organizer locked in. */
export function withVotes(result: PlanTripResult, votes: Record<string, string>, me?: string, choice: Choice | null = null) {
  const tally: Record<string, number> = {};
  for (const planId of Object.values(votes)) tally[planId] = (tally[planId] ?? 0) + 1;
  const chosen = choice && result.plans.some((p) => p.id === choice.planId) ? choice : null;
  return { ...result, votes: { tally, total: Object.keys(votes).length, mine: me ? (votes[me] ?? null) : null }, choice: chosen };
}

/**
 * Who books what once a plan is locked in: each person their own flight,
 * the organizer the stay for everyone. Links come pre-filled.
 */
export function bookingView(
  trip: Trip,
  result: PlanTripResult | undefined,
  choice: Choice | null,
  booked: { memberId: string; kind: BookingKind }[],
  me?: Member,
) {
  const plan = choice && result?.plans.find((p) => p.id === choice.planId);
  if (!plan || !result) return { chosen: null };
  const has = (memberId: string, kind: BookingKind) => booked.some((b) => b.memberId === memberId && b.kind === kind);
  const organizer = trip.members.find((m) => m.role === "organizer");
  const { start: checkIn, end: checkOut } = result.dateOption;
  const guests = plan.facts.groupSize;
  const stay = {
    guests,
    rooms: Math.max(1, Math.ceil(guests / 2)),
    links: {
      ...(plan.links.stay ? { direct: plan.links.stay } : {}),
      ...staySearchUrls({ place: trip.destination.name, checkIn, checkOut, guests, rooms: Math.max(1, Math.ceil(guests / 2)) }),
    },
  };
  const flightFor = (origin: string | undefined) => {
    const fact = origin ? plan.facts.flights.find((f) => f.origin === origin) : undefined;
    if (!fact) return null;
    return {
      ...fact,
      url:
        plan.links.flights[fact.origin] ??
        flightSearchUrl({ origin: fact.origin, destination: trip.destination.airport, depart: checkIn, return: checkOut }),
    };
  };
  return {
    chosen: { planId: plan.id, letter: plan.facts.letter, stayName: plan.facts.stayName, dates: result.dates, chosenAt: choice.chosenAt },
    stayBooker: organizer ? { memberId: organizer.id, name: organizer.name } : null,
    stay,
    group: trip.members.map((m) => ({
      memberId: m.id,
      name: m.name,
      role: m.role,
      going: !result.cannotMake.includes(m.name) && Boolean(m.constraints),
      flightBooked: has(m.id, "flight"),
      ...(m.id === organizer?.id ? { stayBooked: has(m.id, "stay") } : {}),
    })),
    mine: me
      ? {
          flight: flightFor(me.constraints?.origin),
          flightBooked: has(me.id, "flight"),
          isStayBooker: me.id === organizer?.id,
          stayBooked: has(me.id, "stay"),
        }
      : null,
  };
}

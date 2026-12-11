import { type FlightOffer, type Money, type MustHave, type StayOffer, type Trip, hourOf, money } from "@tragent/shared";

/** Food and activities estimate per person for the whole stay. Meals included cuts it to 30%. */
export function extrasPerPerson(trip: Trip, stay: StayOffer, nights: number): Money {
  const daily = trip.destination.dailyExtrasPerPerson.amount;
  return money(daily * nights * (stay.mealsIncluded ? 0.3 : 1), trip.currency);
}

/** Lands between 10pm and 5am. */
export function isLateArrival(local: string): boolean {
  const h = hourOf(local);
  return h >= 22 || h < 5;
}

export function isDaytimeArrival(local: string): boolean {
  const h = hourOf(local);
  return h >= 9 && h < 20;
}

export function missedMustHaves(
  mustHaves: MustHave[],
  stay: StayOffer,
  flight: FlightOffer,
  groupSize: number,
): MustHave[] {
  return mustHaves.filter((m) => {
    switch (m) {
      case "nonstop":
        return !(flight.outbound.stops === 0 && flight.inbound.stops === 0);
      case "own_bed":
        return stay.beds < groupSize;
      default:
        return !stay.amenities.includes(m);
    }
  });
}

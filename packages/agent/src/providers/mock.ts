import { type FlightOffer, type StayOffer, addMinutesLocal, money, nightsBetween } from "@tragent/shared";
import type { FlightSearch, StaySearch, TravelProvider } from "./types.js";

/** Round-trip base fare per person, in dollars, for the cheapest slot. */
const ORIGIN_BASE: Record<string, number> = { JFK: 290, EWR: 270, LGA: 300, BOS: 320 };
/** Shifts arrival times a little per origin so arrivals don't all match. */
const ORIGIN_ARRIVAL_SHIFT: Record<string, number> = { JFK: 0, EWR: -10, LGA: 5, BOS: 40 };

const SLOTS = [
  { key: "pm-nonstop", depart: "18:10", arrive: "23:40", stops: 0, extra: 0, carrier: "Sample Air", back: ["06:30", "10:55"] },
  { key: "midday-1stop", depart: "10:30", arrive: "16:45", stops: 1, extra: 20, carrier: "Sample Air", back: ["12:00", "20:15"] },
  { key: "am-nonstop", depart: "08:05", arrive: "11:50", stops: 0, extra: 50, carrier: "Sample Air", back: ["13:10", "17:45"] },
] as const;

const STAYS = [
  { key: "condo", name: "Condo with a pool", area: "Quieter side of town", bedrooms: 3, beds: 6, sleeps: 6, amenities: ["pool", "quiet", "kitchen"], meals: false, rating: 8.4, nightly: 330 },
  { key: "villa", name: "Beachfront villa", area: "On the beach", bedrooms: 6, beds: 6, sleeps: 8, amenities: ["beach", "pool", "nightlife", "kitchen"], meals: false, rating: 9.1, nightly: 465 },
  { key: "resort", name: "All-inclusive resort, 3 rooms", area: "Resort strip", bedrooms: 3, beds: 6, sleeps: 6, amenities: ["beach", "pool", "nightlife", "meals"], meals: true, rating: 9.3, nightly: 1140 },
  { key: "downtown", name: "Downtown hotel, 2 rooms", area: "Downtown", bedrooms: 2, beds: 4, sleeps: 4, amenities: ["nightlife"], meals: false, rating: 7.2, nightly: 150 },
] as const;

/**
 * Predictable sample data so the planner can be built and tested without
 * API keys. Prices and times are made up and labelled as such.
 */
export class MockProvider implements TravelProvider {
  readonly name = "sample";

  async searchFlights(q: FlightSearch): Promise<FlightOffer[]> {
    const base = ORIGIN_BASE[q.origin] ?? 400;
    const shift = ORIGIN_ARRIVAL_SHIFT[q.origin] ?? 0;
    return SLOTS.map((slot) => ({
      id: `sample_${q.origin}_${slot.key}_${q.departDate}`,
      provider: this.name,
      origin: q.origin,
      destination: q.destination,
      outbound: {
        departAt: `${q.departDate}T${slot.depart}`,
        arriveAt: addMinutesLocal(`${q.departDate}T${slot.arrive}`, shift),
        stops: slot.stops,
        carrier: slot.carrier,
      },
      inbound: {
        departAt: `${q.returnDate}T${slot.back[0]}`,
        arriveAt: `${q.returnDate}T${slot.back[1]}`,
        stops: slot.stops,
        carrier: slot.carrier,
      },
      pricePerPerson: money((base + slot.extra) * 100),
    }));
  }

  async searchStays(q: StaySearch): Promise<StayOffer[]> {
    const nights = nightsBetween(q.checkIn, q.checkOut);
    return STAYS.map((s) => ({
      id: `sample_stay_${s.key}_${q.checkIn}`,
      provider: this.name,
      name: s.name,
      area: s.area,
      bedrooms: s.bedrooms,
      beds: s.beds,
      sleeps: s.sleeps,
      amenities: [...s.amenities],
      mealsIncluded: s.meals,
      rating: s.rating,
      totalPrice: money(s.nightly * nights * 100),
      nights,
    }));
  }
}

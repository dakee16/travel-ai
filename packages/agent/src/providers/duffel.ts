import { type FlightLeg, type FlightOffer, type StayOffer, divideEvenly, fromDecimal, nightsBetween } from "@tragent/shared";
import type { FlightSearch, StaySearch, TravelProvider } from "./types.js";

const DUFFEL_API = "https://api.duffel.com";

/* Only the fields we read from Duffel's responses. */
interface DuffelSegment {
  departing_at?: string;
  arriving_at?: string;
  marketing_carrier?: { name?: string; iata_code?: string };
  marketing_carrier_flight_number?: string;
}
interface DuffelSlice {
  segments?: DuffelSegment[];
}
interface DuffelOffer {
  id: string;
  total_amount: string;
  total_currency: string;
  expires_at?: string;
  owner?: { name?: string };
  slices?: DuffelSlice[];
}
interface DuffelStayResult {
  id: string;
  cheapest_rate_total_amount?: string;
  cheapest_rate_currency?: string;
  expires_at?: string;
  accommodation?: {
    id?: string;
    name?: string;
    rating?: number | null;
    review_score?: number | null;
    amenities?: { type?: string }[] | null;
    location?: { address?: { city_name?: string } };
  };
}

function toLeg(slice: DuffelSlice | undefined, fallbackCarrier: string): FlightLeg | undefined {
  const segments = slice?.segments ?? [];
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (!first?.departing_at || !last?.arriving_at) return undefined;
  return {
    departAt: first.departing_at.slice(0, 16),
    arriveAt: last.arriving_at.slice(0, 16),
    stops: segments.length - 1,
    carrier: first.marketing_carrier?.name ?? fallbackCarrier,
    flightNumber: first.marketing_carrier?.iata_code && first.marketing_carrier_flight_number
      ? `${first.marketing_carrier.iata_code}${first.marketing_carrier_flight_number}`
      : undefined,
  };
}

/** Maps Duffel amenity types onto the tags the planner checks. */
function amenityTags(types: string[]): string[] {
  const tags = new Set<string>();
  for (const t of types) {
    if (t.includes("pool")) tags.add("pool");
    if (t.includes("beach")) tags.add("beach");
    if (t.includes("restaurant")) tags.add("restaurant");
    if (t.includes("kitchen")) tags.add("kitchen");
  }
  return [...tags];
}

/**
 * Real flight and hotel search through Duffel (Duffel-Version v2).
 * Not yet run against a live account: test it with a duffel_test_ token
 * before trusting the field mapping.
 */
export class DuffelProvider implements TravelProvider {
  /** "duffel_test" for duffel_test_ tokens (Duffel Airways, test hotels), "duffel" for live. */
  readonly name: string;

  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.name = token.startsWith("duffel_test_") ? "duffel_test" : "duffel";
  }

  private async post<T>(path: string, data: unknown): Promise<T> {
    const res = await this.fetchImpl(`${DUFFEL_API}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Duffel-Version": "v2",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ data }),
    });
    if (!res.ok) {
      throw new Error(`Duffel ${path} failed with ${res.status}: ${(await res.text()).slice(0, 500)}`);
    }
    const body = (await res.json()) as { data: T };
    return body.data;
  }

  async searchFlights(q: FlightSearch): Promise<FlightOffer[]> {
    const data = await this.post<{ offers?: DuffelOffer[] }>("/air/offer_requests?return_offers=true", {
      slices: [
        { origin: q.origin, destination: q.destination, departure_date: q.departDate },
        { origin: q.destination, destination: q.origin, departure_date: q.returnDate },
      ],
      passengers: Array.from({ length: q.passengers }, () => ({ type: "adult" })),
      cabin_class: "economy",
    });

    const offers: FlightOffer[] = [];
    for (const o of data.offers ?? []) {
      const carrier = o.owner?.name ?? "Airline";
      const outbound = toLeg(o.slices?.[0], carrier);
      const inbound = toLeg(o.slices?.[1], carrier);
      if (!outbound || !inbound) continue;
      // Duffel quotes the total for all passengers; take one person's share.
      const perPerson = divideEvenly(fromDecimal(o.total_amount, o.total_currency), q.passengers)[0]!;
      offers.push({
        id: o.id,
        provider: this.name,
        origin: q.origin,
        destination: q.destination,
        outbound,
        inbound,
        pricePerPerson: perPerson,
        expiresAt: o.expires_at,
      });
    }
    return offers;
  }

  async searchStays(q: StaySearch): Promise<StayOffer[]> {
    const data = await this.post<{ results?: DuffelStayResult[] }>("/stays/search", {
      rooms: q.rooms,
      location: {
        radius: q.radiusKm,
        geographic_coordinates: { latitude: q.latitude, longitude: q.longitude },
      },
      check_in_date: q.checkIn,
      check_out_date: q.checkOut,
      guests: Array.from({ length: q.guests }, () => ({ type: "adult" })),
    });

    const nights = nightsBetween(q.checkIn, q.checkOut);
    const stays: StayOffer[] = [];
    for (const r of data.results ?? []) {
      if (!r.cheapest_rate_total_amount || !r.cheapest_rate_currency) continue;
      const types = (r.accommodation?.amenities ?? []).map((a) => (a.type ?? "").toLowerCase());
      stays.push({
        id: r.id,
        provider: this.name,
        name: r.accommodation?.name ?? "Hotel",
        area: r.accommodation?.location?.address?.city_name ?? "",
        bedrooms: q.rooms,
        // Hotel search is per room; assume two beds per room until rates say otherwise.
        beds: q.rooms * 2,
        sleeps: q.guests,
        amenities: amenityTags(types),
        mealsIncluded: false,
        rating: r.accommodation?.review_score ?? r.accommodation?.rating ?? undefined,
        totalPrice: fromDecimal(r.cheapest_rate_total_amount, r.cheapest_rate_currency),
        nights,
        expiresAt: r.expires_at,
      });
    }
    return stays;
  }
}

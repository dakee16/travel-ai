import { describe, expect, it } from "vitest";
import type { FlightOffer, StayOffer } from "@tragent/shared";
import { DuffelProvider, FallbackProvider, MockProvider, planTrip, sampleTrip, type TravelProvider } from "../src/index.js";

/** Stands in for Duffel's test mode: real-looking flights, no hotels nearby. */
class FlightsOnly implements TravelProvider {
  readonly name = "duffel_test";
  private readonly mock = new MockProvider();
  async searchFlights(q: Parameters<TravelProvider["searchFlights"]>[0]): Promise<FlightOffer[]> {
    return (await this.mock.searchFlights(q)).map((o) => ({ ...o, id: `t_${o.id}`, provider: this.name }));
  }
  async searchStays(): Promise<StayOffer[]> {
    return [];
  }
}

class Broken implements TravelProvider {
  readonly name = "duffel";
  async searchFlights(): Promise<FlightOffer[]> {
    throw new Error("Duffel /air/offer_requests failed with 401");
  }
  async searchStays(): Promise<StayOffer[]> {
    throw new Error("Duffel /stays/search failed with 403");
  }
}

const now = () => new Date("2026-12-11T12:00:00Z");

describe("FallbackProvider", () => {
  it("uses real flights and sample stays when the real search has no stays", async () => {
    const logs: string[] = [];
    const provider = new FallbackProvider(new FlightsOnly(), new MockProvider(), (m) => logs.push(m));
    const result = await planTrip(sampleTrip(), { provider, now });
    expect(result.plans).toHaveLength(3);
    expect(result.provider).toBe("duffel_test");
    expect(result.sources).toEqual({ flights: ["duffel_test"], stays: ["sample"] });
    expect(logs.some((l) => l.includes("found no stays"))).toBe(true);
  });

  it("falls back to sample data when the real provider errors", async () => {
    const logs: string[] = [];
    const provider = new FallbackProvider(new Broken(), new MockProvider(), (m) => logs.push(m));
    const result = await planTrip(sampleTrip(), { provider, now });
    expect(result.sources).toEqual({ flights: ["sample"], stays: ["sample"] });
    expect(logs.some((l) => l.includes("401"))).toBe(true);
  });

  it("labels sample-only plans", async () => {
    const result = await planTrip(sampleTrip(), { provider: new MockProvider(), now });
    expect(result.sources).toEqual({ flights: ["sample"], stays: ["sample"] });
  });
});

describe("DuffelProvider", () => {
  it("knows a test token from a live one", () => {
    expect(new DuffelProvider("duffel_test_abc").name).toBe("duffel_test");
    expect(new DuffelProvider("duffel_live_abc").name).toBe("duffel");
  });

  it("reads Duffel's flight offers into per-person prices", async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          data: {
            offers: [
              {
                id: "off_1",
                total_amount: "1100.00",
                total_currency: "USD",
                owner: { name: "Duffel Airways" },
                slices: [
                  { segments: [{ departing_at: "2027-03-18T10:30:00", arriving_at: "2027-03-18T14:05:00", marketing_carrier: { name: "Duffel Airways", iata_code: "ZZ" }, marketing_carrier_flight_number: "1234" }] },
                  { segments: [{ departing_at: "2027-03-22T15:00:00", arriving_at: "2027-03-22T19:20:00" }] },
                ],
              },
            ],
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    const offers = await new DuffelProvider("duffel_test_abc", fakeFetch).searchFlights({
      origin: "JFK",
      destination: "CUN",
      departDate: "2027-03-18",
      returnDate: "2027-03-22",
      passengers: 2,
    });
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      provider: "duffel_test",
      pricePerPerson: { amount: 55000, currency: "USD" },
      outbound: { departAt: "2027-03-18T10:30", stops: 0, carrier: "Duffel Airways", flightNumber: "ZZ1234" },
    });
  });
});

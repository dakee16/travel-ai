import type { FlightOffer, StayOffer } from "@tragent/shared";

export interface FlightSearch {
  origin: string;
  destination: string;
  departDate: string;
  returnDate: string;
  passengers: number;
}

export interface StaySearch {
  latitude: number;
  longitude: number;
  radiusKm: number;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: number;
}

/** Anything that can find flights and stays: sample data today, Duffel with a key. */
export interface TravelProvider {
  readonly name: string;
  searchFlights(query: FlightSearch): Promise<FlightOffer[]>;
  searchStays(query: StaySearch): Promise<StayOffer[]>;
}

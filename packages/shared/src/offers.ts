import type { Money } from "./money.js";

/** Times are local to each airport: "YYYY-MM-DDTHH:mm". */
export interface FlightLeg {
  departAt: string;
  arriveAt: string;
  stops: number;
  carrier: string;
  flightNumber?: string;
}

export interface FlightOffer {
  id: string;
  provider: string;
  origin: string;
  destination: string;
  outbound: FlightLeg;
  inbound: FlightLeg;
  pricePerPerson: Money;
  bookingUrl?: string;
  expiresAt?: string;
}

export interface StayOffer {
  id: string;
  provider: string;
  name: string;
  area: string;
  bedrooms: number;
  beds: number;
  sleeps: number;
  /** Lower-case tags such as "beach", "pool", "nightlife", "quiet", "kitchen", "meals". */
  amenities: string[];
  mealsIncluded: boolean;
  rating?: number;
  totalPrice: Money;
  nights: number;
  bookingUrl?: string;
  expiresAt?: string;
}

import type { FlightOffer, StayOffer } from "@tragent/shared";
import type { FlightSearch, StaySearch, TravelProvider } from "./types.js";

/**
 * Tries the real provider first and falls back (usually to sample data) when
 * it errors or finds nothing, so a trip still gets plans. Every offer keeps
 * its own `provider`, so the page can say which prices are real.
 *
 * Why: Duffel's test mode only has hotels at one test location, and Stays
 * access can be off on an account, so stay searches often come back empty.
 */
export class FallbackProvider implements TravelProvider {
  readonly name: string;

  constructor(
    private readonly primary: TravelProvider,
    private readonly fallback: TravelProvider,
    private readonly log: (message: string) => void = console.warn,
  ) {
    this.name = primary.name;
  }

  async searchFlights(q: FlightSearch): Promise<FlightOffer[]> {
    return this.attempt(`flights ${q.origin}→${q.destination}`, () => this.primary.searchFlights(q), () => this.fallback.searchFlights(q));
  }

  async searchStays(q: StaySearch): Promise<StayOffer[]> {
    return this.attempt("stays", () => this.primary.searchStays(q), () => this.fallback.searchStays(q));
  }

  private async attempt<T>(what: string, primary: () => Promise<T[]>, fallback: () => Promise<T[]>): Promise<T[]> {
    try {
      const found = await primary();
      if (found.length > 0) return found;
      this.log(`${this.primary.name} found no ${what}; using ${this.fallback.name} data`);
    } catch (err) {
      this.log(`${this.primary.name} ${what} failed (${(err as Error).message}); using ${this.fallback.name} data`);
    }
    return fallback();
  }
}

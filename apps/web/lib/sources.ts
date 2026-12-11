/** Where a round of plans got its prices, as the API reports it. */
export interface Sources {
  flights: string[];
  stays: string[];
}

/**
 * A plain note about which prices aren't real yet, or null when they all are.
 * Older plan rounds have no `sources`, only the provider name.
 */
export function priceNote(sources: Sources | undefined, provider: string): string | null {
  const s = sources ?? { flights: [provider], stays: [provider] };
  const allSample = (list: string[]) => list.length > 0 && list.every((x) => x === "sample");
  if (allSample(s.flights) && allSample(s.stays)) {
    return "Sample prices for now. Live flight and stay prices switch on once fare search is connected.";
  }
  const notes: string[] = [];
  if (s.flights.includes("duffel_test")) notes.push("Flights come from Duffel's test airline, so they aren't real fares");
  else if (allSample(s.flights)) notes.push("Flight prices are samples");
  else if (s.flights.includes("sample")) notes.push("Some flight prices are samples");
  if (allSample(s.stays)) notes.push("stay prices are samples");
  else if (s.stays.includes("sample")) notes.push("some stay prices are samples");
  else if (s.stays.includes("duffel_test")) notes.push("stays are Duffel test hotels");
  if (notes.length === 0) return null;
  const text = notes.join(", and ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

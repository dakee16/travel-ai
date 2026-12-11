/** Common home airports, offered as suggestions (any 3-letter code works). */
export const HOME_AIRPORTS: { code: string; city: string }[] = [
  { code: "JFK", city: "New York JFK" },
  { code: "LGA", city: "New York LaGuardia" },
  { code: "EWR", city: "Newark" },
  { code: "BOS", city: "Boston" },
  { code: "PHL", city: "Philadelphia" },
  { code: "DCA", city: "Washington Reagan" },
  { code: "IAD", city: "Washington Dulles" },
  { code: "ATL", city: "Atlanta" },
  { code: "MIA", city: "Miami" },
  { code: "FLL", city: "Fort Lauderdale" },
  { code: "MCO", city: "Orlando" },
  { code: "CLT", city: "Charlotte" },
  { code: "ORD", city: "Chicago O'Hare" },
  { code: "MDW", city: "Chicago Midway" },
  { code: "DTW", city: "Detroit" },
  { code: "MSP", city: "Minneapolis" },
  { code: "DFW", city: "Dallas/Fort Worth" },
  { code: "IAH", city: "Houston" },
  { code: "AUS", city: "Austin" },
  { code: "DEN", city: "Denver" },
  { code: "PHX", city: "Phoenix" },
  { code: "LAS", city: "Las Vegas" },
  { code: "LAX", city: "Los Angeles" },
  { code: "SFO", city: "San Francisco" },
  { code: "SEA", city: "Seattle" },
  { code: "YYZ", city: "Toronto" },
];

/** Names people type for cities with more than one airport. */
const ALIASES: Record<string, string[]> = {
  nyc: ["JFK", "LGA", "EWR"],
  ny: ["JFK", "LGA", "EWR"],
  "new york": ["JFK", "LGA", "EWR"],
  "new york city": ["JFK", "LGA", "EWR"],
  dc: ["DCA", "IAD"],
  washington: ["DCA", "IAD"],
  "washington dc": ["DCA", "IAD"],
  chicago: ["ORD", "MDW"],
  la: ["LAX"],
  sf: ["SFO"],
  vegas: ["LAS"],
  dallas: ["DFW"],
};

/**
 * Airports matching what someone typed: a 3-letter code, or a city name.
 * "JFK" → [JFK]; "Boston" → [BOS]; "New York" or "NYC" → [JFK, LGA, EWR].
 * A 3-letter code we don't list still counts (any airport works).
 */
export function findAirports(input: string): { code: string; city: string }[] {
  const text = input.trim().toLowerCase().replace(/[.!]+$/, "").replace(/\s+/g, " ");
  if (!text) return [];
  const alias = ALIASES[text];
  if (alias) return alias.map((code) => HOME_AIRPORTS.find((a) => a.code === code)!);
  if (/^[a-z]{3}$/.test(text)) {
    return [HOME_AIRPORTS.find((a) => a.code.toLowerCase() === text) ?? { code: text.toUpperCase(), city: text.toUpperCase() }];
  }
  return HOME_AIRPORTS.filter((a) => a.city.toLowerCase().includes(text));
}

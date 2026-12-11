import { type Trip, money, tripSchema } from "@tragent/shared";

/**
 * The Cancún trip from the design canvas: 6 friends, 3 home airports,
 * private budgets and different must-haves. Used by the demo and the tests.
 */
export function sampleTrip(): Trip {
  return tripSchema.parse({
    id: "trip_cancun",
    title: "Cancún with the crew",
    kind: "friends",
    currency: "USD",
    destination: {
      name: "Cancún",
      airport: "CUN",
      latitude: 21.1619,
      longitude: -86.8515,
      dailyExtrasPerPerson: money(10000),
    },
    dateOptions: [
      { id: "d1", start: "2027-03-11", end: "2027-03-15" },
      { id: "d2", start: "2027-03-18", end: "2027-03-22" },
      { id: "d3", start: "2027-03-25", end: "2027-03-29" },
    ],
    members: [
      { id: "alex", name: "Alex", role: "organizer", constraints: { dateOptionIds: ["d2", "d3"], budget: money(120000), origin: "JFK", mustHaves: ["beach", "nightlife"] } },
      { id: "maya", name: "Maya", role: "member", constraints: { dateOptionIds: ["d1", "d2", "d3"], budget: money(150000), origin: "JFK", mustHaves: ["own_bed"] } },
      { id: "sam", name: "Sam", role: "member", constraints: { dateOptionIds: ["d2"], budget: money(100000), origin: "EWR", mustHaves: [] } },
      { id: "leo", name: "Leo", role: "member", constraints: { dateOptionIds: ["d1", "d2"], budget: money(130000), origin: "JFK", mustHaves: ["nonstop"] } },
      { id: "jordan", name: "Jordan", role: "member", constraints: { dateOptionIds: ["d2", "d3"], budget: money(120000), origin: "BOS", mustHaves: ["pool"] } },
      { id: "priya", name: "Priya", role: "member", constraints: { dateOptionIds: ["d2", "d3"], budget: money(110000), origin: "JFK", mustHaves: ["beach"] } },
    ],
  });
}

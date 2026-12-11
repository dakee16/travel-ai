import { describe, expect, it } from "vitest";
import { MockProvider } from "@tragent/agent";
import { createApp } from "../src/routes.js";
import { MemoryStore } from "../src/store.js";

const json = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const friends = [
  { name: "Maya", origin: "JFK", budget: 150000, dates: ["d1", "d2"], mustHaves: ["own_bed"] },
  { name: "Sam", origin: "EWR", budget: 100000, dates: ["d2"], mustHaves: [] },
  { name: "Leo", origin: "JFK", budget: 130000, dates: ["d2"], mustHaves: ["nonstop"] },
  { name: "Jordan", origin: "BOS", budget: 120000, dates: ["d2"], mustHaves: ["pool"] },
  { name: "Priya", origin: "JFK", budget: 110000, dates: ["d2"], mustHaves: ["beach"] },
];

async function setUpTrip() {
  const app = createApp({ store: new MemoryStore(), provider: new MockProvider() });
  const created = await app.request(
    "/trips",
    json({
      title: "Cancún with the crew",
      organizerName: "Alex",
      destination: { name: "Cancún", airport: "CUN", latitude: 21.16, longitude: -86.85 },
      dateOptions: [
        { start: "2027-03-11", end: "2027-03-15" },
        { start: "2027-03-18", end: "2027-03-22" },
      ],
    }),
  );
  expect(created.status).toBe(201);
  const { trip, organizerId } = (await created.json()) as { trip: { id: string }; organizerId: string };

  const put = await app.request(`/trips/${trip.id}/members/${organizerId}/constraints`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dateOptionIds: ["d2"], budget: { amount: 120000, currency: "USD" }, origin: "JFK", mustHaves: ["beach", "nightlife"] }),
  });
  expect(put.status).toBe(204);

  const ids: Record<string, string> = { Alex: organizerId };
  for (const f of friends) {
    const res = await app.request(
      `/trips/${trip.id}/members`,
      json({
        name: f.name,
        constraints: { dateOptionIds: f.dates, budget: { amount: f.budget, currency: "USD" }, origin: f.origin, mustHaves: f.mustHaves },
      }),
    );
    expect(res.status).toBe(201);
    ids[f.name] = ((await res.json()) as { memberId: string }).memberId;
  }
  return { app, tripId: trip.id, ids };
}

describe("Tragent API", () => {
  it("creates a trip, lets friends join, and never shows budgets", async () => {
    const { app, tripId } = await setUpTrip();
    const res = await app.request(`/trips/${tripId}`);
    const body = await res.text();
    expect(res.status).toBe(200);
    expect(body).toContain("Cancún with the crew");
    expect(body).toContain("Thu Mar 18 – Mon Mar 22");
    expect(body).not.toMatch(/budget|150000|mustHaves|EWR/);
  });

  it("generates 3 plans and lets members vote", async () => {
    const { app, tripId, ids } = await setUpTrip();
    const res = await app.request(`/trips/${tripId}/plans`, { method: "POST" });
    expect(res.status).toBe(201);
    const result = (await res.json()) as { plans: { id: string; facts: { role: string } }[] };
    expect(result.plans.map((p) => p.facts.role)).toEqual(["value", "best_fit", "splurge"]);
    expect(JSON.stringify(result)).not.toMatch(/budget"\s*:/);

    const villa = result.plans[1]!.id;
    for (const name of ["Alex", "Maya", "Sam", "Leo"]) {
      await app.request(`/trips/${tripId}/votes`, json({ memberId: ids[name], planId: villa }));
    }
    const last = await app.request(`/trips/${tripId}/votes`, json({ memberId: ids.Jordan, planId: result.plans[0]!.id }));
    const { tally } = (await last.json()) as { tally: Record<string, number> };
    expect(tally[villa]).toBe(4);
  });

  it("splits expenses and settles up with few payments", async () => {
    const { app, tripId, ids } = await setUpTrip();
    await app.request(`/trips/${tripId}/expenses`, json({ payerId: ids.Maya, description: "Villa", amount: "1860" }));
    await app.request(`/trips/${tripId}/expenses`, json({ payerId: ids.Alex, description: "Groceries", amount: "240.00" }));
    await app.request(`/trips/${tripId}/expenses`, json({ payerId: ids.Jordan, description: "Catamaran", amount: "540" }));

    const res = await app.request(`/trips/${tripId}/balances`);
    const { balances, transfers } = (await res.json()) as {
      balances: { name: string; formatted: string; owes: boolean }[];
      transfers: { fromName: string; toName: string; amount: string }[];
    };
    expect(balances.find((b) => b.name === "Maya")).toMatchObject({ formatted: "$1,420", owes: false });
    expect(balances.find((b) => b.name === "Sam")).toMatchObject({ formatted: "$440", owes: true });
    expect(transfers.length).toBeLessThanOrEqual(5);
    expect(transfers).toContainEqual({ from: ids.Alex, to: ids.Jordan, fromName: "Alex", toName: "Jordan", amount: "$100" });
  });

  it("rejects bad input with clear errors", async () => {
    const { app, tripId } = await setUpTrip();
    const badAirport = await app.request(
      `/trips/${tripId}/members`,
      json({ name: "Zed", constraints: { dateOptionIds: ["d2"], budget: { amount: 1, currency: "USD" }, origin: "jfk" } }),
    );
    expect(badAirport.status).toBe(400);

    const badDate = await app.request(
      `/trips/${tripId}/members`,
      json({ name: "Zed", constraints: { dateOptionIds: ["d9"], budget: { amount: 1, currency: "USD" }, origin: "JFK" } }),
    );
    expect(badDate.status).toBe(422);

    const otherCurrency = await app.request(`/trips/${tripId}/expenses`, json({ payerId: "x", description: "Taxi", amount: "20", currency: "MXN" }));
    expect(otherCurrency.status).toBe(422);

    expect((await app.request("/trips/nope")).status).toBe(404);
  });

  it("explains when there is nothing to plan yet", async () => {
    const app = createApp({ store: new MemoryStore(), provider: new MockProvider() });
    const created = await app.request(
      "/trips",
      json({
        title: "Empty",
        organizerName: "Alex",
        destination: { name: "Cancún", airport: "CUN", latitude: 21.16, longitude: -86.85 },
        dateOptions: [{ start: "2027-03-18", end: "2027-03-22" }],
      }),
    );
    const { trip } = (await created.json()) as { trip: { id: string } };
    const res = await app.request(`/trips/${trip.id}/plans`, { method: "POST" });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { message: string }).message).toMatch(/Nobody has added/);
  });
});

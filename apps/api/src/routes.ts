import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { PlanningError, planTrip, type PlanWriter, type TravelProvider } from "@tragent/agent";
import {
  type Trip,
  computeBalances,
  constraintsSchema,
  destinationSchema,
  formatDateRange,
  formatMoney,
  fromDecimal,
  isoDate,
  money,
  simplifyDebts,
  splitEqually,
  tripSchema,
} from "@tragent/shared";
import type { Store } from "./store.js";

class NotFound extends Error {}
class Unprocessable extends Error {}

const createTripBody = z.object({
  title: z.string().min(1).max(120),
  kind: z.enum(["friends", "offsite"]).default("friends"),
  currency: z.string().length(3).default("USD"),
  organizerName: z.string().min(1).max(60),
  destination: destinationSchema,
  dateOptions: z
    .array(z.object({ start: isoDate, end: isoDate }).refine((d) => d.end > d.start, "End must be after start"))
    .min(1)
    .max(6),
});

const joinBody = z.object({
  name: z.string().min(1).max(60),
  constraints: constraintsSchema.optional(),
});

const voteBody = z.object({ memberId: z.string(), planId: z.string() });

const expenseBody = z.object({
  payerId: z.string(),
  description: z.string().min(1).max(120),
  /** Decimal string, e.g. "240.00". */
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Use an amount like 240 or 240.50"),
  currency: z.string().length(3).optional(),
  splitAmong: z.array(z.string()).min(1).optional(),
});

/** What anyone in the group may see: no budgets, no must-haves, no airports. */
export function publicTrip(trip: Trip) {
  return {
    id: trip.id,
    title: trip.title,
    kind: trip.kind,
    currency: trip.currency,
    destination: { name: trip.destination.name, airport: trip.destination.airport },
    dateOptions: trip.dateOptions.map((d) => ({ ...d, label: formatDateRange(d.start, d.end) })),
    members: trip.members.map((m) => ({ id: m.id, name: m.name, role: m.role, hasAnswered: Boolean(m.constraints) })),
  };
}

export interface AppDeps {
  store: Store;
  provider: TravelProvider;
  writer?: PlanWriter;
}

export function createApp({ store, provider, writer }: AppDeps) {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof z.ZodError) return c.json({ error: "invalid_request", issues: err.issues }, 400);
    if (err instanceof NotFound) return c.json({ error: "not_found", message: err.message }, 404);
    if (err instanceof Unprocessable) return c.json({ error: "unprocessable", message: err.message }, 422);
    if (err instanceof PlanningError) return c.json({ error: "cannot_plan", message: err.message }, 422);
    console.error(err);
    return c.json({ error: "server_error" }, 500);
  });

  const loadTrip = async (id: string) => {
    const trip = await store.getTrip(id);
    if (!trip) throw new NotFound(`No trip with id ${id}`);
    return trip;
  };

  const checkConstraints = (trip: Trip, dateOptionIds: string[]) => {
    const unknown = dateOptionIds.filter((id) => !trip.dateOptions.some((d) => d.id === id));
    if (unknown.length) throw new Unprocessable(`Unknown date options: ${unknown.join(", ")}`);
  };

  app.get("/", (c) => c.json({ name: "Tragent API", docs: "See README.md for routes", health: "/health" }));
  app.get("/health", (c) => c.json({ ok: true, provider: provider.name, writer: writer?.name ?? "template" }));

  // Organizer starts a trip.
  app.post("/trips", async (c) => {
    const body = createTripBody.parse(await c.req.json());
    const organizerId = randomUUID();
    const trip = tripSchema.parse({
      id: randomUUID(),
      title: body.title,
      kind: body.kind,
      currency: body.currency.toUpperCase(),
      destination: body.destination,
      dateOptions: body.dateOptions.map((d, i) => ({ id: `d${i + 1}`, ...d })),
      members: [{ id: organizerId, name: body.organizerName, role: "organizer" }],
    });
    await store.createTrip(trip);
    return c.json({ trip: publicTrip(trip), organizerId }, 201);
  });

  app.get("/trips/:id", async (c) => c.json(publicTrip(await loadTrip(c.req.param("id")))));

  // A friend opens the trip link and joins, optionally with their answers.
  app.post("/trips/:id/members", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const body = joinBody.parse(await c.req.json());
    if (body.constraints) checkConstraints(trip, body.constraints.dateOptionIds);
    const memberId = randomUUID();
    trip.members.push({ id: memberId, name: body.name, role: "member", constraints: body.constraints });
    await store.saveTrip(trip);
    return c.json({ memberId }, 201);
  });

  // Dates, private budget, airport and must-haves.
  app.put("/trips/:id/members/:memberId/constraints", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const member = trip.members.find((m) => m.id === c.req.param("memberId"));
    if (!member) throw new NotFound("No such member on this trip");
    const constraints = constraintsSchema.parse(await c.req.json());
    checkConstraints(trip, constraints.dateOptionIds);
    member.constraints = constraints;
    await store.saveTrip(trip);
    return c.body(null, 204);
  });

  app.post("/trips/:id/plans", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const result = await planTrip(trip, { provider, writer });
    await store.setPlans(trip.id, result);
    return c.json(result, 201);
  });

  app.get("/trips/:id/plans", async (c) => {
    const result = await store.getPlans((await loadTrip(c.req.param("id"))).id);
    if (!result) throw new NotFound("No plans yet");
    return c.json(result);
  });

  app.post("/trips/:id/votes", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const body = voteBody.parse(await c.req.json());
    const plans = await store.getPlans(trip.id);
    if (!trip.members.some((m) => m.id === body.memberId)) throw new NotFound("No such member on this trip");
    if (!plans?.plans.some((p) => p.id === body.planId)) throw new NotFound("No such plan on this trip");
    const tally = await store.setVote(trip.id, body.memberId, body.planId);
    return c.json({ tally });
  });

  app.post("/trips/:id/expenses", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const body = expenseBody.parse(await c.req.json());
    const currency = (body.currency ?? trip.currency).toUpperCase();
    if (currency !== trip.currency) {
      throw new Unprocessable(`Currency conversion comes in Phase 2; enter this in ${trip.currency} for now`);
    }
    const memberIds = trip.members.map((m) => m.id);
    const splitAmong = body.splitAmong ?? memberIds;
    const strangers = [body.payerId, ...splitAmong].filter((id) => !memberIds.includes(id));
    if (strangers.length) throw new NotFound(`Not on this trip: ${strangers.join(", ")}`);

    const amount = fromDecimal(body.amount, currency);
    const expense = {
      id: randomUUID(),
      tripId: trip.id,
      payerId: body.payerId,
      description: body.description,
      amount,
      shares: splitEqually(amount, splitAmong),
      createdAt: new Date().toISOString(),
    };
    await store.addExpense(expense);
    return c.json({ id: expense.id, amount: formatMoney(amount) }, 201);
  });

  app.get("/trips/:id/balances", async (c) => {
    const trip = await loadTrip(c.req.param("id"));
    const expenses = await store.listExpenses(trip.id);
    const balances = computeBalances(expenses, trip.currency);
    const name = (id: string) => trip.members.find((m) => m.id === id)?.name ?? "Someone";
    return c.json({
      balances: trip.members.map((m) => {
        const amount = balances.get(m.id) ?? 0;
        return { memberId: m.id, name: m.name, amount, formatted: formatMoney(money(Math.abs(amount), trip.currency)), owes: amount < 0 };
      }),
      transfers: simplifyDebts(balances, trip.currency).map((t) => ({
        from: t.from,
        to: t.to,
        fromName: name(t.from),
        toName: name(t.to),
        amount: formatMoney(t.amount),
      })),
    });
  });

  return app;
}

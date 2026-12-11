import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { PlanningError, planTrip, type PlanTripResult, type PlanWriter, type TravelProvider } from "@tragent/agent";
import {
  type Member,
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
import { newMemberToken, newTripCode, parseToken, secretMatches } from "./auth.js";
import { DEFAULT_LIMITS, type Limits, type Rule, waitText } from "./limits.js";
import type { Store } from "./store.js";

class NotFound extends Error {}
class Unprocessable extends Error {}
class Unauthorized extends Error {}
class Forbidden extends Error {}
class RateLimited extends Error {
  constructor(
    message: string,
    readonly retryAfter: number,
  ) {
    super(message);
  }
}

const MAX_MEMBERS = 30;

const createTripBody = z.object({
  title: z.string().trim().min(1).max(120),
  kind: z.enum(["friends", "offsite"]).default("friends"),
  currency: z.string().length(3).default("USD"),
  organizerName: z.string().trim().min(1).max(60),
  destination: destinationSchema,
  dateOptions: z
    .array(z.object({ start: isoDate, end: isoDate }).refine((d) => d.end > d.start, "End must be after start"))
    .min(1)
    .max(6),
});

const joinBody = z.object({ name: z.string().trim().min(1).max(60) });
const voteBody = z.object({ planId: z.string() });

const expenseBody = z.object({
  /** Who paid; defaults to the person adding it. */
  payerId: z.string().optional(),
  description: z.string().trim().min(1).max(120),
  /** Decimal string, e.g. "240.00". */
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Use an amount like 240 or 240.50"),
  currency: z.string().length(3).optional(),
  splitAmong: z.array(z.string()).min(1).optional(),
});

/** What anyone with the link may see: no budgets, no must-haves, no airports. */
export function publicTrip(trip: Trip) {
  return {
    id: trip.id,
    code: trip.code,
    title: trip.title,
    kind: trip.kind,
    currency: trip.currency,
    destination: { name: trip.destination.name, airport: trip.destination.airport },
    dateOptions: trip.dateOptions.map((d) => ({ ...d, label: formatDateRange(d.start, d.end) })),
    members: trip.members.map((m) => ({ id: m.id, name: m.name, role: m.role, hasAnswered: Boolean(m.constraints) })),
  };
}

/** Plans plus the vote count for each. */
function withVotes(result: PlanTripResult, votes: Record<string, string>, me?: string) {
  const tally: Record<string, number> = {};
  for (const planId of Object.values(votes)) tally[planId] = (tally[planId] ?? 0) + 1;
  return { ...result, votes: { tally, total: Object.keys(votes).length, mine: me ? (votes[me] ?? null) : null } };
}

export interface AppDeps {
  store: Store;
  provider: TravelProvider;
  writer?: PlanWriter;
  limits?: Limits;
}

/** The caller's network address. Vercel sets x-real-ip and overwrites x-forwarded-for, so neither can be faked. */
function ipOf(c: Context) {
  return c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

export function createApp({ store, provider, writer, limits = DEFAULT_LIMITS }: AppDeps) {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof z.ZodError) return c.json({ error: "invalid_request", message: err.issues[0]?.message, issues: err.issues }, 400);
    if (err instanceof Unauthorized) return c.json({ error: "unauthorized", message: err.message }, 401);
    if (err instanceof Forbidden) return c.json({ error: "forbidden", message: err.message }, 403);
    if (err instanceof RateLimited) {
      c.header("Retry-After", String(err.retryAfter));
      return c.json({ error: "rate_limited", message: err.message, retryAfter: err.retryAfter }, 429);
    }
    if (err instanceof NotFound) return c.json({ error: "not_found", message: err.message }, 404);
    if (err instanceof Unprocessable) return c.json({ error: "unprocessable", message: err.message }, 422);
    if (err instanceof PlanningError) return c.json({ error: "cannot_plan", message: err.message }, 422);
    const code = (err as { code?: string }).code;
    console.error(`${c.req.method} ${c.req.path} failed${code ? ` (${code})` : ""}:`, err);
    return c.json({ error: "server_error", message: "Something went wrong on our side." }, 500);
  });

  /** Counts a hit; over the limit → 429 with a wait time people can read. */
  const enforce = async (key: string, rule: Rule, message: string) => {
    const { hits, resetIn } = await store.hit(key, rule.window);
    if (hits > rule.limit) throw new RateLimited(`${message} Try again in ${waitText(resetIn)}.`, resetIn);
  };

  const loadTrip = async (ref: string) => {
    const trip = await store.getTrip(ref);
    if (!trip) throw new NotFound("This trip link doesn't exist.");
    return trip;
  };

  /** The member calling, proven by their token. */
  const requireMember = async (c: Context, trip: Trip): Promise<Member> => {
    const parsed = parseToken(c.req.header("authorization"));
    if (!parsed) throw new Unauthorized("Join the trip first.");
    const hash = await store.getTokenHash(trip.id, parsed.memberId);
    const member = trip.members.find((m) => m.id === parsed.memberId);
    if (!hash || !member || !secretMatches(parsed.secret, hash)) throw new Unauthorized("That sign-in isn't valid for this trip.");
    return member;
  };

  const optionalMember = async (c: Context, trip: Trip) =>
    c.req.header("authorization") ? requireMember(c, trip).catch(() => undefined) : undefined;

  app.get("/", (c) => c.json({ name: "Tragent API", docs: "See README.md for routes", health: "/health" }));
  app.get("/health", async (c) => {
    const db = await store.check();
    return c.json({ ok: db.ok, store: store.kind, ...(db.ok ? {} : { db }), provider: provider.name, writer: writer?.name ?? "template" });
  });

  // Organizer starts a trip and gets their own token back.
  app.post("/trips", async (c) => {
    const body = createTripBody.parse(await c.req.json());
    const ip = ipOf(c);
    await enforce(`trip:ip:${ip}:h`, limits.createTripPerIpHour, "Lots of new trips from this network.");
    await enforce(`trip:ip:${ip}:d`, limits.createTripPerIpDay, "Lots of new trips from this network today.");
    const organizerId = randomUUID();
    const trip = tripSchema.parse({
      id: randomUUID(),
      code: newTripCode(),
      title: body.title,
      kind: body.kind,
      currency: body.currency.toUpperCase(),
      destination: body.destination,
      dateOptions: body.dateOptions.map((d, i) => ({ id: `d${i + 1}`, ...d })),
      members: [{ id: organizerId, name: body.organizerName, role: "organizer" }],
    });
    const { token, hash } = newMemberToken(organizerId);
    await store.createTrip(trip, hash);
    return c.json({ trip: publicTrip(trip), memberId: organizerId, token }, 201);
  });

  app.get("/trips/:ref", async (c) => c.json(publicTrip(await loadTrip(c.req.param("ref")))));

  // A friend opens the trip link and joins.
  app.post("/trips/:ref/members", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const { name } = joinBody.parse(await c.req.json());
    await enforce(`join:ip:${ipOf(c)}:h`, limits.joinPerIpHour, "Lots of people joined trips from this network just now.");
    await enforce(`join:trip:${trip.id}:h`, limits.joinPerTripHour, "Lots of people joined this trip in the last hour.");
    if (trip.members.length >= MAX_MEMBERS) throw new Unprocessable(`Trips are limited to ${MAX_MEMBERS} people for now.`);
    const memberId = randomUUID();
    const { token, hash } = newMemberToken(memberId);
    await store.addMember(trip.id, { id: memberId, name, role: "member" }, hash);
    return c.json({ memberId, token }, 201);
  });

  // Your own details, including your private budget. Only you can read them.
  app.get("/trips/:ref/me", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const votes = await store.getVotes(trip.id);
    return c.json({ id: me.id, name: me.name, role: me.role, constraints: me.constraints ?? null, vote: votes[me.id] ?? null });
  });

  // Dates, private budget, airport and must-haves.
  app.put("/trips/:ref/me/constraints", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const constraints = constraintsSchema.parse(await c.req.json());
    await enforce(`answers:${me.id}:h`, limits.answersPerMemberHour, "You've updated your answers a lot this hour.");
    const unknown = constraints.dateOptionIds.filter((id) => !trip.dateOptions.some((d) => d.id === id));
    if (unknown.length) throw new Unprocessable(`Unknown date options: ${unknown.join(", ")}`);
    if (constraints.budget.currency !== trip.currency) throw new Unprocessable(`Enter your budget in ${trip.currency}.`);
    await store.setConstraints(trip.id, me.id, constraints);
    return c.body(null, 204);
  });

  // Only the organizer runs the planner (it costs money on every run).
  app.post("/trips/:ref/plans", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    if (me.role !== "organizer") throw new Forbidden("Only the organizer can get new plans.");
    const again = "You've asked for new plans a lot.";
    await enforce(`plans:trip:${trip.id}:h`, limits.plansPerTripHour, again);
    await enforce(`plans:trip:${trip.id}:d`, limits.plansPerTripDay, again);
    await enforce(`plans:ip:${ipOf(c)}:d`, limits.plansPerIpDay, again);
    await enforce("plans:all:d", limits.plansGlobalDay, "Tragent has reached today's planning limit.");
    const result = await planTrip(trip, { provider, writer });
    await store.setPlans(trip.id, result);
    return c.json(withVotes(result, {}, me.id), 201);
  });

  app.get("/trips/:ref/plans", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const result = await store.getPlans(trip.id);
    if (!result) return c.json(null);
    const me = await optionalMember(c, trip);
    return c.json(withVotes(result, await store.getVotes(trip.id), me?.id));
  });

  app.put("/trips/:ref/me/vote", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const { planId } = voteBody.parse(await c.req.json());
    await enforce(`vote:${me.id}:h`, limits.votesPerMemberHour, "Lots of vote changes this hour.");
    const result = await store.getPlans(trip.id);
    if (!result?.plans.some((p) => p.id === planId)) throw new NotFound("That plan isn't in the latest round.");
    await store.setVote(trip.id, me.id, planId);
    return c.json(withVotes(result, await store.getVotes(trip.id), me.id).votes);
  });

  app.post("/trips/:ref/expenses", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const body = expenseBody.parse(await c.req.json());
    await enforce(`expense:${me.id}:h`, limits.expensesPerMemberHour, "Lots of expenses added this hour.");
    const currency = (body.currency ?? trip.currency).toUpperCase();
    if (currency !== trip.currency) {
      throw new Unprocessable(`Currency conversion comes in Phase 2; enter this in ${trip.currency} for now.`);
    }
    const memberIds = trip.members.map((m) => m.id);
    const payerId = body.payerId ?? me.id;
    const splitAmong = body.splitAmong ?? memberIds;
    const strangers = [payerId, ...splitAmong].filter((id) => !memberIds.includes(id));
    if (strangers.length) throw new NotFound(`Not on this trip: ${strangers.join(", ")}`);

    const amount = fromDecimal(body.amount, currency);
    const expense = {
      id: randomUUID(),
      tripId: trip.id,
      payerId,
      description: body.description,
      amount,
      shares: splitEqually(amount, splitAmong),
      createdAt: new Date().toISOString(),
    };
    await store.addExpense(expense);
    return c.json({ id: expense.id, amount: formatMoney(amount) }, 201);
  });

  app.get("/trips/:ref/balances", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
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

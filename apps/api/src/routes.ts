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
  applyPayments,
  simplifyDebts,
  splitEqually,
  tripSchema,
} from "@tragent/shared";
import { newMemberToken, newTripCode, parseToken, secretMatches } from "./auth.js";
import { DEFAULT_LIMITS, type Limits, type Rule, waitText } from "./limits.js";
import { flightSearchUrl, staySearchUrls } from "./booking.js";
import { cleanHandles, payHandlesSchema, payLinks } from "./payLinks.js";
import type { BookingKind, Choice, Store } from "./store.js";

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
const paymentBody = z.object({
  toMemberId: z.string(),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Use an amount like 310 or 310.50"),
});
const choiceBody = z.object({ planId: z.string().nullable() });
const bookedBody = z.object({ booked: z.boolean() });
const bookingKind = z.enum(["flight", "stay"]);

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

const nameOf = (trip: Trip) => (id: string) => trip.members.find((m) => m.id === id)?.name ?? "Someone";

/** The organizer, or one of the people involved, can change or delete something. */
function canChange(trip: Trip, me: Member, involved: (string | undefined)[]) {
  return me.role === "organizer" || involved.includes(me.id);
}

/** Plans plus the vote count for each and the plan the organizer locked in. */
function withVotes(result: PlanTripResult, votes: Record<string, string>, me?: string, choice: Choice | null = null) {
  const tally: Record<string, number> = {};
  for (const planId of Object.values(votes)) tally[planId] = (tally[planId] ?? 0) + 1;
  const chosen = choice && result.plans.some((p) => p.id === choice.planId) ? choice : null;
  return { ...result, votes: { tally, total: Object.keys(votes).length, mine: me ? (votes[me] ?? null) : null }, choice: chosen };
}

/**
 * Who books what once a plan is locked in: each person their own flight,
 * the organizer the stay for everyone. Links come pre-filled.
 */
function bookingView(
  trip: Trip,
  result: PlanTripResult | undefined,
  choice: Choice | null,
  booked: { memberId: string; kind: BookingKind }[],
  me?: Member,
) {
  const plan = choice && result?.plans.find((p) => p.id === choice.planId);
  if (!plan || !result) return { chosen: null };
  const has = (memberId: string, kind: BookingKind) => booked.some((b) => b.memberId === memberId && b.kind === kind);
  const organizer = trip.members.find((m) => m.role === "organizer");
  const { start: checkIn, end: checkOut } = result.dateOption;
  const guests = plan.facts.groupSize;
  const stay = {
    guests,
    rooms: Math.max(1, Math.ceil(guests / 2)),
    links: {
      ...(plan.links.stay ? { direct: plan.links.stay } : {}),
      ...staySearchUrls({ place: trip.destination.name, checkIn, checkOut, guests, rooms: Math.max(1, Math.ceil(guests / 2)) }),
    },
  };
  const flightFor = (origin: string | undefined) => {
    const fact = origin ? plan.facts.flights.find((f) => f.origin === origin) : undefined;
    if (!fact) return null;
    return {
      ...fact,
      url:
        plan.links.flights[fact.origin] ??
        flightSearchUrl({ origin: fact.origin, destination: trip.destination.airport, depart: checkIn, return: checkOut }),
    };
  };
  return {
    chosen: { planId: plan.id, letter: plan.facts.letter, stayName: plan.facts.stayName, dates: result.dates, chosenAt: choice.chosenAt },
    stayBooker: organizer ? { memberId: organizer.id, name: organizer.name } : null,
    stay,
    group: trip.members.map((m) => ({
      memberId: m.id,
      name: m.name,
      role: m.role,
      going: !result.cannotMake.includes(m.name) && Boolean(m.constraints),
      flightBooked: has(m.id, "flight"),
      ...(m.id === organizer?.id ? { stayBooked: has(m.id, "stay") } : {}),
    })),
    mine: me
      ? {
          flight: flightFor(me.constraints?.origin),
          flightBooked: has(me.id, "flight"),
          isStayBooker: me.id === organizer?.id,
          stayBooked: has(me.id, "stay"),
        }
      : null,
  };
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
    const [votes, handles] = await Promise.all([store.getVotes(trip.id), store.getPayHandles(trip.id)]);
    return c.json({
      id: me.id,
      name: me.name,
      role: me.role,
      constraints: me.constraints ?? null,
      vote: votes[me.id] ?? null,
      payHandles: handles[me.id] ?? {},
    });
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
    return c.json(withVotes(result, await store.getVotes(trip.id), me?.id, await store.getChoice(trip.id)));
  });

  // The organizer locks in the plan the group is going with (null unlocks it).
  app.post("/trips/:ref/choice", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    if (me.role !== "organizer") throw new Forbidden("Only the organizer can lock in a plan.");
    const { planId } = choiceBody.parse(await c.req.json());
    await enforce(`choice:${trip.id}:h`, limits.choicePerTripHour, "Lots of plan changes this hour.");
    const result = await store.getPlans(trip.id);
    if (planId && !result?.plans.some((p) => p.id === planId)) throw new NotFound("That plan isn't in the latest round.");
    await store.setChoice(trip.id, planId);
    return c.json(bookingView(trip, result, await store.getChoice(trip.id), await store.listBooked(trip.id), me));
  });

  // Who books what, with links filled in. Your own part when you send your token.
  app.get("/trips/:ref/booking", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await optionalMember(c, trip);
    const [result, choice, booked] = await Promise.all([store.getPlans(trip.id), store.getChoice(trip.id), store.listBooked(trip.id)]);
    return c.json(bookingView(trip, result, choice, booked, me));
  });

  // "I booked my flight" / "I booked the stay" (and undo).
  app.put("/trips/:ref/me/booked/:kind", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const kind = bookingKind.parse(c.req.param("kind"));
    const { booked } = bookedBody.parse(await c.req.json());
    await enforce(`booked:${me.id}:h`, limits.bookingsPerMemberHour, "Lots of booking changes this hour.");
    const [result, choice] = await Promise.all([store.getPlans(trip.id), store.getChoice(trip.id)]);
    if (!choice || !result?.plans.some((p) => p.id === choice.planId)) throw new Unprocessable("The organizer hasn't locked in a plan yet.");
    if (kind === "stay" && me.role !== "organizer") throw new Forbidden("The organizer books the stay for everyone.");
    await store.setBooked(trip.id, me.id, kind, booked);
    return c.json(bookingView(trip, result, choice, await store.listBooked(trip.id), me));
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
    const splitAmong = [...new Set(body.splitAmong ?? memberIds)];
    const strangers = [payerId, ...splitAmong].filter((id) => !memberIds.includes(id));
    if (strangers.length) throw new NotFound(`Not on this trip: ${strangers.join(", ")}`);

    const amount = fromDecimal(body.amount, currency);
    if (amount.amount <= 0) throw new Unprocessable("Enter an amount above zero.");
    const expense = {
      id: randomUUID(),
      tripId: trip.id,
      payerId,
      description: body.description,
      amount,
      shares: splitEqually(amount, splitAmong),
      createdAt: new Date().toISOString(),
      addedBy: me.id,
    };
    await store.addExpense(expense);
    return c.json({ id: expense.id, amount: formatMoney(amount) }, 201);
  });

  /** Expenses and paybacks are for people on the trip, not anyone holding the link. */
  app.get("/trips/:ref/expenses", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const name = nameOf(trip);
    const [expenses, payments] = await Promise.all([store.listExpenses(trip.id), store.listPayments(trip.id)]);
    return c.json({
      expenses: expenses
        .slice()
        .reverse()
        .map((e) => ({
          id: e.id,
          description: e.description,
          amount: e.amount,
          formatted: formatMoney(e.amount),
          payer: { id: e.payerId, name: name(e.payerId) },
          addedBy: e.addedBy ? { id: e.addedBy, name: name(e.addedBy) } : null,
          shares: e.shares.map((s) => ({ memberId: s.memberId, name: name(s.memberId), formatted: formatMoney(s.amount) })),
          createdAt: e.createdAt,
          canDelete: canChange(trip, me, [e.addedBy, e.payerId]),
        })),
      payments: payments
        .slice()
        .reverse()
        .map((p) => ({
          id: p.id,
          from: { id: p.from, name: name(p.from) },
          to: { id: p.to, name: name(p.to) },
          amount: p.amount,
          formatted: formatMoney(p.amount),
          createdAt: p.createdAt,
          canDelete: canChange(trip, me, [p.from, p.to]),
        })),
    });
  });

  app.delete("/trips/:ref/expenses/:id", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const expense = (await store.listExpenses(trip.id)).find((e) => e.id === c.req.param("id"));
    if (!expense) throw new NotFound("That expense isn't on this trip.");
    if (!canChange(trip, me, [expense.addedBy, expense.payerId])) {
      throw new Forbidden("Only whoever added or paid for it, or the organizer, can delete this expense.");
    }
    await store.deleteExpense(trip.id, expense.id);
    return c.body(null, 204);
  });

  // "I paid Maya back $310": counts toward evening out.
  app.post("/trips/:ref/payments", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const body = paymentBody.parse(await c.req.json());
    await enforce(`payment:${me.id}:h`, limits.expensesPerMemberHour, "Lots of payments recorded this hour.");
    if (body.toMemberId === me.id) throw new Unprocessable("You can't pay yourself back.");
    if (!trip.members.some((m) => m.id === body.toMemberId)) throw new NotFound("That person isn't on this trip.");
    const amount = fromDecimal(body.amount, trip.currency);
    if (amount.amount <= 0) throw new Unprocessable("Enter an amount above zero.");
    const payment = { id: randomUUID(), tripId: trip.id, from: me.id, to: body.toMemberId, amount, createdAt: new Date().toISOString() };
    await store.addPayment(payment);
    return c.json({ id: payment.id, amount: formatMoney(amount) }, 201);
  });

  app.delete("/trips/:ref/payments/:id", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const payment = (await store.listPayments(trip.id)).find((p) => p.id === c.req.param("id"));
    if (!payment) throw new NotFound("That payment isn't on this trip.");
    if (!canChange(trip, me, [payment.from, payment.to])) throw new Forbidden("Only the two people in this payment can undo it.");
    await store.deletePayment(trip.id, payment.id);
    return c.body(null, 204);
  });

  // How you'd like to be paid back: Venmo, PayPal, Cash App (any or none).
  app.put("/trips/:ref/me/pay-handles", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const handles = cleanHandles(payHandlesSchema.parse(await c.req.json()));
    await enforce(`answers:${me.id}:h`, limits.answersPerMemberHour, "You've updated your details a lot this hour.");
    await store.setPayHandles(trip.id, me.id, handles);
    return c.json({ payHandles: handles });
  });

  // Who's up and who's down, after paybacks, and the fewest payments to even out.
  app.get("/trips/:ref/balances", async (c) => {
    const trip = await loadTrip(c.req.param("ref"));
    const me = await requireMember(c, trip);
    const [expenses, payments, handles] = await Promise.all([
      store.listExpenses(trip.id),
      store.listPayments(trip.id),
      store.getPayHandles(trip.id),
    ]);
    const balances = applyPayments(computeBalances(expenses, trip.currency), payments, trip.currency);
    const name = nameOf(trip);
    const show = (amount: number) => formatMoney(money(Math.abs(amount), trip.currency));
    const mine = balances.get(me.id) ?? 0;
    return c.json({
      total: { amount: expenses.reduce((t, e) => t + e.amount.amount, 0), currency: trip.currency },
      totalFormatted: show(expenses.reduce((t, e) => t + e.amount.amount, 0)),
      me: { amount: mine, formatted: show(mine), owes: mine < 0, even: mine === 0 },
      balances: trip.members.map((m) => {
        const amount = balances.get(m.id) ?? 0;
        return { memberId: m.id, name: m.name, amount, formatted: show(amount), owes: amount < 0 };
      }),
      transfers: simplifyDebts(balances, trip.currency).map((t) => ({
        from: t.from,
        to: t.to,
        fromName: name(t.from),
        toName: name(t.to),
        amount: t.amount,
        formatted: formatMoney(t.amount),
        involvesMe: t.from === me.id || t.to === me.id,
        // Only the person paying gets links, filled in for this amount.
        ...(t.from === me.id ? { payLinks: payLinks(handles[t.to] ?? {}, t.amount.amount, trip.currency, `Tragent: ${trip.title}`) } : {}),
      })),
    });
  });

  return app;
}

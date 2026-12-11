import { randomUUID } from "node:crypto";
import { PlanningError, planTrip, type PlanTripResult, type PlanWriter, type TravelProvider } from "@tragent/agent";
import {
  type Member,
  type MustHave,
  type Trip,
  constraintsSchema,
  findAirports,
  formatDateRange,
  formatMoney,
  money,
} from "@tragent/shared";
import { newMemberToken, newTripCode } from "../auth.js";
import { MAX_MEMBERS, type Limits, type Rule, waitText } from "../limits.js";
import type { Store, WaContact, WaMember } from "../store.js";
import { bookingView, withVotes } from "../views.js";
import type { OutMessage, WaSender, WaTo } from "./client.js";
import type { Inbound } from "./webhook.js";

/** Meta allows free-form messages for 24 hours after someone's last message; stay a little inside it. */
const WINDOW_MS = 23.5 * 3600_000;
const SIGNIN_MINUTES = 30;

const MUST_HAVES: { value: MustHave; label: string }[] = [
  { value: "beach", label: "Beach" },
  { value: "pool", label: "Pool" },
  { value: "nightlife", label: "Nightlife" },
  { value: "quiet", label: "Quiet nights" },
  { value: "own_bed", label: "Own bed" },
  { value: "nonstop", label: "Nonstop flights" },
];

const BUDGET_PRESETS = [80000, 150000, 250000];

/** Words people can type instead of tapping, mapped to what they do. */
const COMMANDS: Record<string, string> = {
  stop: "stop",
  unsubscribe: "stop",
  start: "start",
  resume: "start",
  help: "help",
  menu: "help",
  options: "help",
  status: "status",
  plans: "plans",
  "see plans": "plans",
  vote: "plans",
  change: "change",
  edit: "change",
  answers: "change",
  "change answers": "change",
  "change my answers": "change",
  trip: "trip",
  link: "trip",
  "trip page": "trip",
  website: "trip",
  switch: "switch",
  trips: "switch",
  book: "book",
  booking: "book",
  "what to book": "book",
  cancel: "cancel",
  "get plans": "make",
  "make plans": "make",
  "new plans": "make",
};

const text = (t: string): OutMessage => ({ kind: "text", text: t });
const buttons = (t: string, ...bs: [id: string, title: string][]): OutMessage => ({
  kind: "buttons",
  text: t,
  buttons: bs.map(([id, title]) => ({ id, title })),
});

const firstName = (name?: string) => name?.trim().split(/\s+/)[0]?.slice(0, 30) || undefined;
const list = (names: string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

function ago(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hour${hours === 1 ? "" : "s"} ago` : `${Math.round(hours / 24)} days ago`;
}

export interface BotDeps {
  store: Store;
  sender: WaSender;
  provider: TravelProvider;
  writer?: PlanWriter;
  limits: Limits;
  /** The website, for trip page links, e.g. https://tragent.app. */
  webUrl?: string;
  /** An approved template for messages outside the 24-hour window: {{1}} name, {{2}} trip, {{3}} the news. */
  template?: { name: string; language: string };
  now?: () => number;
}

export type Bot = ReturnType<typeof createBot>;

class LimitReached extends Error {}

/**
 * Tragent on WhatsApp: one-on-one chats that join or connect someone to a
 * trip, ask the same four questions as the trip link, show plans with vote
 * buttons, tell people what to book, and send reminders. It only talks
 * about trips (Meta's rules bar general-purpose chatbots).
 */
export function createBot(deps: BotDeps) {
  const { store, sender, limits } = deps;
  const now = deps.now ?? Date.now;

  const enforce = async (key: string, rule: Rule, message: string) => {
    const { hits, resetIn } = await store.hit(key, rule.window);
    if (hits > rule.limit) throw new LimitReached(`${message} Try again in ${waitText(resetIn)}.`);
  };

  const toOf = (c: WaContact): WaTo => (c.phone ? { phone: c.phone } : { userId: c.userId });
  const inWindow = (c: WaContact) => Boolean(c.lastInboundAt && Date.parse(c.lastInboundAt) > now() - WINDOW_MS);

  async function sendAll(to: WaTo, messages: OutMessage[]) {
    for (const m of messages) await sender.send(to, m);
  }

  /** The trip a contact is talking about: the one they picked, else the one they joined last. */
  async function current(contact: WaContact): Promise<{ trip: Trip; me: Member } | undefined> {
    const trips = await store.waTrips(contact.id);
    const pick = trips.find((t) => t.tripId === contact.state.tripId) ?? trips[0];
    if (!pick) return undefined;
    const trip = await store.getTrip(pick.tripId);
    const me = trip?.members.find((m) => m.id === pick.memberId);
    if (!trip || !me) return undefined;
    contact.state.tripId = trip.id;
    contact.state.memberId = me.id;
    return { trip, me };
  }

  // ---------- The four questions ----------

  function askDates(contact: WaContact, trip: Trip, intro = ""): OutMessage {
    contact.state = { ...contact.state, ask: "dates", draft: {} };
    const opts = trip.dateOptions.map((d) => formatDateRange(d.start, d.end));
    const head = intro ? `${intro}\n\n` : "";
    if (opts.length === 1) {
      return buttons(`${head}*When can you go?* The trip is ${opts[0]}. Does that work for you?`, ["dates:all", "Yes, I can go"], ["dates:none", "No, I can't"]);
    }
    const numbered = opts.map((o, i) => `${i + 1}. ${o}`).join("\n");
    if (opts.length === 2) {
      return buttons(
        `${head}*When can you go?*\n\n${numbered}`,
        [`dates:${trip.dateOptions[0]!.id}`, "Just option 1"],
        [`dates:${trip.dateOptions[1]!.id}`, "Just option 2"],
        ["dates:all", "Both work"],
      );
    }
    return buttons(
      `${head}*When can you go?*\n\n${numbered}\n\nReply with every number that works, like 1 3.`,
      ["dates:all", "All of them"],
      ["dates:none", "None of them"],
    );
  }

  function askBudget(contact: WaContact, trip: Trip): OutMessage {
    contact.state.ask = "budget";
    const show = (minor: number) => formatMoney(money(minor, trip.currency));
    return buttons(
      `*What's your budget per person, all in?* That's flights, stay, food and activities.\n\n` +
        `🔒 Only Tragent sees this. The group just sees whether a plan fits everyone.\n\nTap one or type an amount, like 1200.`,
      ...BUDGET_PRESETS.map((b): [string, string] => [`budget:${b}`, show(b)]),
    );
  }

  function askOrigin(contact: WaContact): OutMessage {
    contact.state.ask = "origin";
    return text("*Which airport will you fly from?* Type the 3-letter code, like JFK, or your city.");
  }

  function askMustHaves(contact: WaContact): OutMessage {
    contact.state.ask = "must_haves";
    return buttons(
      `*Anything you need?* Reply with the numbers, like 2 6.\n\n${MUST_HAVES.map((m, i) => `${i + 1}. ${m.label}`).join("\n")}`,
      ["must:none", "Nothing special"],
    );
  }

  /** Handles an answer to the question waiting; returns what to say next. */
  async function answer(contact: WaContact, trip: Trip, me: Member, said: string, id: string): Promise<OutMessage[]> {
    const state = contact.state;
    const draft = (state.draft ??= {});
    const lower = said.toLowerCase();
    switch (state.ask) {
      case "dates": {
        let ids: string[] | null = null;
        if (id === "dates:all") ids = trip.dateOptions.map((d) => d.id);
        else if (id === "dates:none") ids = [];
        else if (id.startsWith("dates:")) ids = trip.dateOptions.some((d) => d.id === id.slice(6)) ? [id.slice(6)] : null;
        else if (/\b(all|both|any|every)\b/.test(lower) || /^(yes|yep|yeah|y)\b/.test(lower)) ids = trip.dateOptions.map((d) => d.id);
        else if (/\b(none|no|nope|can't|cannot)\b/.test(lower)) ids = [];
        else {
          const picks = [...said.matchAll(/\d+/g)].map((n) => trip.dateOptions[Number(n[0]) - 1]?.id);
          if (picks.length && picks.every(Boolean)) ids = [...new Set(picks as string[])];
        }
        if (ids === null) return [text("Reply with the numbers that work, like 1 2."), askDates(contact, trip)];
        if (ids.length === 0) {
          contact.state = { tripId: state.tripId, memberId: state.memberId };
          const organizer = trip.members.find((m) => m.role === "organizer");
          return [
            text(
              `No problem. Tragent plans around the dates ${organizer && organizer.id !== me.id ? organizer.name : "the organizer"} picked, ` +
                `so let them know. Reply CHANGE if your dates open up.`,
            ),
          ];
        }
        draft.dateOptionIds = ids;
        return [askBudget(contact, trip)];
      }
      case "budget": {
        let minor: number | null = null;
        if (id.startsWith("budget:")) minor = Number(id.slice(7));
        else {
          const m = said.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k)?/i);
          if (m) minor = Math.round(Number(m[1]) * (m[2] ? 1000 : 1) * 100);
        }
        if (!minor || minor < 5000 || minor > 10_000_000) {
          return [text(`Type your budget as a number, like 1200 (in ${trip.currency}).`), askBudget(contact, trip)];
        }
        draft.budget = minor;
        return [askOrigin(contact)];
      }
      case "origin": {
        const code = id.startsWith("origin:") ? id.slice(7) : undefined;
        const found = code ? [{ code, city: code }] : findAirports(said);
        if (found.length === 0) return [text("I don't know that one. Type the airport's 3-letter code, like JFK or LAX.")];
        if (found.length > 1) {
          return [
            {
              kind: "list",
              text: "Which airport?",
              button: "Pick an airport",
              rows: found.map((a) => ({ id: `origin:${a.code}`, title: a.code, description: a.city })),
            },
          ];
        }
        draft.origin = found[0]!.code;
        return [askMustHaves(contact)];
      }
      case "must_haves": {
        let picks: MustHave[] | null = null;
        if (id === "must:none" || /^(none|no|nope|nothing|n\/a|na)\b/.test(lower)) picks = [];
        else {
          const byNumber = [...said.matchAll(/\d+/g)].map((n) => MUST_HAVES[Number(n[0]) - 1]?.value);
          const byWord = MUST_HAVES.filter((m) => lower.includes(m.label.toLowerCase().split(" ")[0]!)).map((m) => m.value);
          const all = [...byNumber, ...byWord];
          if (all.length && byNumber.every(Boolean)) picks = [...new Set(all as MustHave[])];
        }
        if (picks === null) return [text("Reply with the numbers, like 2 6, or tap Nothing special."), askMustHaves(contact)];
        draft.mustHaves = picks;
        return finish(contact, trip, me);
      }
      default:
        return [];
    }
  }

  async function finish(contact: WaContact, trip: Trip, me: Member): Promise<OutMessage[]> {
    const draft = contact.state.draft ?? {};
    const parsed = constraintsSchema.safeParse({
      dateOptionIds: draft.dateOptionIds,
      budget: { amount: draft.budget, currency: trip.currency },
      origin: draft.origin,
      mustHaves: draft.mustHaves ?? [],
    });
    if (!parsed.success) return [text("Something was missing, so let's go again."), askDates(contact, trip)];
    await enforce(`answers:${me.id}:h`, limits.answersPerMemberHour, "You've updated your answers a lot this hour.");
    const firstTime = !me.constraints;
    await store.setConstraints(trip.id, me.id, parsed.data);
    contact.state = { tripId: trip.id, memberId: me.id };
    const fresh = (await store.getTrip(trip.id))!;
    const done = fresh.members.filter((m) => m.constraints).length;
    const c = parsed.data;
    const dates = trip.dateOptions.filter((d) => c.dateOptionIds.includes(d.id)).map((d) => formatDateRange(d.start, d.end));
    const musts = MUST_HAVES.filter((m) => c.mustHaves.includes(m.value)).map((m) => m.label);
    const hasPlans = Boolean(await store.getPlans(trip.id));
    const everyone = done === fresh.members.length;
    const organizerNext = me.role === "organizer" && (everyone || hasPlans);
    const body =
      `Saved ✓\n\nDates: ${dates.join(", ")}\nBudget: ${formatMoney(c.budget)} per person (only you see this)\nFlying from: ${c.origin}\n` +
      `Must-haves: ${musts.length ? musts.join(", ") : "nothing special"}\n\n${done} of ${fresh.members.length} have answered. ` +
      (organizerNext
        ? hasPlans
          ? "Get new plans to include your changes?"
          : "Everyone's in, so you can get plans now."
        : `${hasPlans || me.role === "organizer" ? "" : "I'll message you when plans are ready. "}Reply CHANGE to edit.`);
    if (firstTime) await answered(trip.id, me.id);
    return [organizerNext ? buttons(body, ["cmd:make", "Get plans"], ["cmd:status", "Status"]) : text(body)];
  }

  // ---------- Plans, votes and booking ----------

  async function plansMessages(trip: Trip, me: Member, result: PlanTripResult, intro = ""): Promise<OutMessage[]> {
    const [votes, choice] = await Promise.all([store.getVotes(trip.id), store.getChoice(trip.id)]);
    const view = withVotes(result, votes, me.id, choice);
    const lines = result.plans.map((p) => {
      const f = p.facts;
      const fit = f.fitsEveryone ? "Fits everyone's budget" : `Over budget for ${f.aboveBudgetCount} ${f.aboveBudgetCount === 1 ? "person" : "people"}`;
      return (
        `*Plan ${f.letter} · ${f.roleText}*\n${f.stayName}${f.stayArea ? `, ${f.stayArea}` : ""}\n` +
        `${f.perPerson} per person for flights and stay (about ${f.allInEstimate} all in)\n${fit}\n` +
        `Why: ${p.why}\nTrade-off: ${p.tradeoff}`
      );
    });
    const checked = result.plans[0] ? `Prices checked ${ago(result.plans[0].pricesCheckedAt, now())}. They can change until you book.` : "";
    const missing = result.cannotMake.length ? `Can't make these dates: ${list(result.cannotMake)}\n` : "";
    const summary = text(
      `${intro ? `${intro}\n\n` : ""}*${result.plans.length} plans for ${trip.title}* · ${result.dates}\n\n${lines.join("\n\n")}\n\n${missing}${checked}`,
    );
    const tally = result.plans.map((p) => `${p.facts.letter} ${view.votes.tally[p.id] ?? 0}`).join(" · ");
    const mine = result.plans.find((p) => p.id === view.votes.mine);
    if (view.choice) {
      const chosen = result.plans.find((p) => p.id === view.choice!.planId)!;
      return [summary, text(`The group is going with *Plan ${chosen.facts.letter}*. Reply BOOK to see what to book.`)];
    }
    return [
      summary,
      buttons(
        `${mine ? `You voted for Plan ${mine.facts.letter}. Tap to change.` : "*Which plan do you want?*"}\n\nVotes: ${tally} (${view.votes.total} of ${trip.members.length} voted)`,
        ...result.plans.slice(0, 3).map((p): [string, string] => [`vote:${p.id}`, `Plan ${p.facts.letter}`]),
      ),
    ];
  }

  async function bookingMessages(trip: Trip, me: Member, intro = ""): Promise<OutMessage[]> {
    const [result, choice, booked] = await Promise.all([store.getPlans(trip.id), store.getChoice(trip.id), store.listBooked(trip.id)]);
    const view = bookingView(trip, result, choice, booked, me);
    if (!view.chosen || !("stay" in view)) return [text("The organizer hasn't locked in a plan yet. Reply PLANS to see them and vote.")];
    const mine = view.mine!;
    const going = view.group.filter((g) => g.going);
    const flightsDone = going.filter((g) => g.flightBooked).length;
    const organizer = view.stayBooker;
    const parts = [`${intro ? `${intro}\n\n` : ""}*Going with Plan ${view.chosen.letter}* · ${view.chosen.stayName} · ${view.chosen.dates}`];
    if (mine.flight) {
      const f = mine.flight;
      parts.push(
        mine.flightBooked
          ? `✈️ Your flight from ${f.origin}: booked ✓`
          : `✈️ *Your flight:* ${f.origin} → ${trip.destination.airport}, ${f.carrier}, ${f.nonstop ? "nonstop" : "with a stop"}, ${f.price}\nBook it here: ${f.url}`,
      );
    } else {
      parts.push(me.constraints ? "✈️ This plan has no flight for you (you can't make these dates)." : "✈️ Answer the questions first so Tragent can find your flight. Reply CHANGE.");
    }
    if (mine.isStayBooker) {
      const l = view.stay.links;
      parts.push(
        mine.stayBooked
          ? "🏨 The stay: booked ✓"
          : `🏨 *You book the stay for everyone:* ${view.stay.guests} guests, ${view.stay.rooms} ${view.stay.rooms === 1 ? "room" : "rooms"}\n` +
              [l.direct ? `Their site: ${l.direct}` : "", `Booking.com: ${l.booking}`, `Airbnb: ${l.airbnb}`].filter(Boolean).join("\n"),
      );
    } else if (organizer) {
      parts.push(`🏨 ${organizer.name} books the stay for everyone.`);
    }
    const stayDone = view.group.find((g) => g.memberId === organizer?.memberId)?.stayBooked;
    parts.push(`Booked so far: flights ${flightsDone} of ${going.length} · stay ${stayDone ? "booked" : "not yet"}\nPrices can change until you book.`);
    const body = parts.join("\n\n");
    const actions: [string, string][] = [];
    if (mine.flight && !mine.flightBooked) actions.push(["booked:flight", "I booked my flight"]);
    if (mine.isStayBooker && !mine.stayBooked) actions.push(["booked:stay", "I booked the stay"]);
    // Interactive messages hold 1,024 characters; long links go in a plain message instead.
    if (!actions.length || body.length > 1000) return [text(body), ...(actions.length ? [buttons("Tap once it's booked:", ...actions)] : [])];
    return [buttons(body, ...actions)];
  }

  async function statusText(trip: Trip) {
    const waiting = trip.members.filter((m) => !m.constraints).map((m) => m.name);
    const organizer = trip.members.find((m) => m.role === "organizer");
    const lines = [
      `*${trip.title}* · ${trip.destination.name}${organizer ? ` · organized by ${organizer.name}` : ""}`,
      `Answered: ${trip.members.length - waiting.length} of ${trip.members.length}${waiting.length ? ` (waiting on ${list(waiting)})` : ""}`,
    ];
    const result = await store.getPlans(trip.id);
    if (result) {
      const [votes, choice, booked] = await Promise.all([store.getVotes(trip.id), store.getChoice(trip.id), store.listBooked(trip.id)]);
      const view = withVotes(result, votes, undefined, choice);
      lines.push(
        `Plans: ${result.plans.length} ready · ${view.votes.total} of ${trip.members.length} voted (${result.plans.map((p) => `${p.facts.letter} ${view.votes.tally[p.id] ?? 0}`).join(" · ")})`,
      );
      const chosen = view.choice && result.plans.find((p) => p.id === view.choice!.planId);
      if (chosen) {
        const b = bookingView(trip, result, choice, booked);
        if (b.chosen && "group" in b) {
          const going = b.group.filter((g) => g.going);
          lines.push(`Going with Plan ${chosen.facts.letter} · flights booked ${going.filter((g) => g.flightBooked).length} of ${going.length}`);
        }
      }
    } else {
      lines.push("Plans: not yet");
    }
    return lines.join("\n");
  }

  // ---------- Where someone is, and what comes next ----------

  async function home(contact: WaContact, prefix = ""): Promise<OutMessage[]> {
    const here = await current(contact);
    const head = prefix ? `${prefix}\n\n` : "";
    if (!here) {
      return [
        text(
          `${head}Hi! I'm Tragent. I help groups plan trips: everyone answers a few questions, I find 3 plans with real prices, and the group votes.\n\n` +
            `To join a trip, open the trip link your friend shared and tap *Continue on WhatsApp*, or send me the trip code like this: join k7m2qx9wpd`,
        ),
      ];
    }
    const { trip, me } = here;
    if (!me.constraints) return [askDates(contact, trip, `${head}Let's get your answers for *${trip.title}*, ${me.name}. 4 quick questions.`)];
    const result = await store.getPlans(trip.id);
    if (result && (await store.getChoice(trip.id))) return bookingMessages(trip, me, prefix);
    if (result) return plansMessages(trip, me, result, prefix);
    const waiting = trip.members.filter((m) => !m.constraints).map((m) => m.name);
    const body =
      `${head}You're all set for *${trip.title}* ✓\n\n${trip.members.length - waiting.length} of ${trip.members.length} have answered` +
      (waiting.length ? ` (waiting on ${list(waiting)}).` : ".") +
      (me.role === "organizer" ? "" : " I'll message you when plans are ready.") +
      "\n\nReply HELP to see what else I can do.";
    return me.role === "organizer" ? [buttons(body, ["cmd:make", "Get plans"], ["cmd:status", "Status"])] : [text(body)];
  }

  function helpMessage(trip: Trip | undefined, me: Member | undefined): OutMessage {
    const rows = [
      { id: "cmd:status", title: "Status", description: "Who's answered and voted" },
      { id: "cmd:plans", title: "Plans", description: "See the plans and vote" },
      { id: "cmd:book", title: "What to book", description: "Once a plan is locked in" },
      { id: "cmd:change", title: "Change my answers", description: "Dates, budget, airport, must-haves" },
      { id: "cmd:trip", title: "Trip page", description: "Open this trip on the web" },
      { id: "cmd:switch", title: "Switch trip", description: "If you're on more than one" },
      { id: "cmd:stop", title: "Stop updates", description: "No more reminders from Tragent" },
    ];
    if (me?.role === "organizer") rows.splice(2, 0, { id: "cmd:make", title: "Get plans", description: "Search flights and stays now" });
    return {
      kind: "list",
      text: `Here's what I can do${trip ? ` for *${trip.title}*` : ""}. You can also type these words.`,
      button: "Options",
      rows,
    };
  }

  // ---------- Joining and connecting ----------

  async function connectWithCode(contact: WaContact, code: string): Promise<OutMessage[]> {
    const found = await store.takeCode(code.toLowerCase(), "whatsapp");
    if (!found) return [text("That code has expired or was already used. Open the trip page and tap *Continue on WhatsApp* again.")];
    await store.linkWa(found.tripId, found.memberId, contact.id);
    contact.state = { tripId: found.tripId, memberId: found.memberId };
    const trip = await store.getTrip(found.tripId);
    const me = trip?.members.find((m) => m.id === found.memberId);
    if (!trip || !me) return home(contact);
    return home(contact, `You're connected to *${trip.title}* as ${me.name} ✓ I'll send updates here. Reply STOP anytime to turn them off.`);
  }

  async function startJoin(contact: WaContact, code: string): Promise<OutMessage[]> {
    const trip = await store.getTrip(code.toLowerCase());
    if (!trip) return [text("I couldn't find a trip with that code. Check the link your friend shared, or ask them to resend it.")];
    const mine = (await store.waTrips(contact.id)).find((t) => t.tripId === trip.id);
    if (mine) {
      contact.state = { tripId: trip.id, memberId: mine.memberId };
      return home(contact, `You're already on *${trip.title}*.`);
    }
    contact.state = { ...contact.state, ask: "join_name", joinTripId: trip.id };
    const organizer = trip.members.find((m) => m.role === "organizer");
    const intro = `*${trip.title}* · ${trip.destination.name}${organizer ? `, organized by ${organizer.name}` : ""}.`;
    const name = firstName(contact.profileName);
    return name
      ? [buttons(`${intro}\n\nJoin as ${name}? That's the name the group will see.`, ["join:yes", `Join as ${name}`], ["join:other", "Use another name"])]
      : [text(`${intro}\n\nWhat's your first name? That's what the group will see.`)];
  }

  async function finishJoin(contact: WaContact, said: string, id: string): Promise<OutMessage[]> {
    const trip = contact.state.joinTripId ? await store.getTrip(contact.state.joinTripId) : undefined;
    if (!trip) {
      contact.state = {};
      return home(contact);
    }
    if (id === "join:other") return [text("Type the name the group should see.")];
    const name = (id === "join:yes" ? firstName(contact.profileName) : said.trim().replace(/\s+/g, " ").slice(0, 60)) ?? "";
    if (!name || name.length < 1 || COMMANDS[name.toLowerCase()]) return [text("Type the name the group should see, like Maya.")];
    await enforce(`join:trip:${trip.id}:h`, limits.joinPerTripHour, "Lots of people joined this trip in the last hour.");
    if (trip.members.length >= MAX_MEMBERS) {
      contact.state = {};
      return [text(`Trips are limited to ${MAX_MEMBERS} people for now, and this one is full.`)];
    }
    const memberId = randomUUID();
    // They sign in on the site later through a link from this chat, so this first token is never shown.
    await store.addMember(trip.id, { id: memberId, name, role: "member" }, newMemberToken(memberId).hash);
    await store.linkWa(trip.id, memberId, contact.id);
    contact.state = { tripId: trip.id, memberId };
    return home(contact, `You're in, ${name}! I'll send updates about *${trip.title}* here. Reply STOP anytime to turn them off.`);
  }

  async function signInLink(trip: Trip, me: Member): Promise<OutMessage[]> {
    if (!deps.webUrl) return [text("The trip page isn't set up yet.")];
    const code = newTripCode(16);
    await store.putCode(code, me.id, "signin", new Date(now() + SIGNIN_MINUTES * 60_000).toISOString());
    return [
      text(
        `Here's the trip page. This link signs you in as ${me.name}, so don't share it. It works once, for ${SIGNIN_MINUTES} minutes:\n` +
          `${deps.webUrl}/t/${trip.code}?s=${code}\n\nTo invite friends, share the plain link instead:\n${deps.webUrl}/t/${trip.code}`,
      ),
    ];
  }

  async function makePlans(contact: WaContact, trip: Trip, me: Member): Promise<OutMessage[]> {
    if (me.role !== "organizer") return [text("Only the organizer can get new plans. Reply STATUS to see where things are.")];
    if (!trip.members.some((m) => m.constraints)) return [text("Nobody has answered yet. Plans need at least one person's dates, budget and airport.")];
    const again = "You've asked for new plans a lot.";
    await enforce(`plans:trip:${trip.id}:h`, limits.plansPerTripHour, again);
    await enforce(`plans:trip:${trip.id}:d`, limits.plansPerTripDay, again);
    await enforce("plans:all:d", limits.plansGlobalDay, "Tragent has reached today's planning limit.");
    await sender.send(toOf(contact), text("Searching flights and stays for everyone. This takes about a minute."));
    await store.saveWaContact(contact);
    try {
      const result = await planTrip(trip, { provider: deps.provider, writer: deps.writer });
      await store.setPlans(trip.id, result);
    } catch (err) {
      if (err instanceof PlanningError) return [text(err.message)];
      throw err;
    }
    // Everyone on WhatsApp gets the plans, the organizer included (refreshed: this chat is in their window).
    await plansReady(trip.id);
    return [];
  }

  async function vote(contact: WaContact, trip: Trip, me: Member, planId: string): Promise<OutMessage[]> {
    const result = await store.getPlans(trip.id);
    const plan = result?.plans.find((p) => p.id === planId);
    if (!result || !plan) return [text("Those plans have been replaced by newer ones."), ...(result ? await plansMessages(trip, me, result) : [])];
    await enforce(`vote:${me.id}:h`, limits.votesPerMemberHour, "Lots of vote changes this hour.");
    await store.setVote(trip.id, me.id, plan.id);
    const view = withVotes(result, await store.getVotes(trip.id), me.id, await store.getChoice(trip.id));
    const tally = result.plans.map((p) => `${p.facts.letter} ${view.votes.tally[p.id] ?? 0}`).join(" · ");
    const body = `Voted for Plan ${plan.facts.letter} ✓\n\nVotes: ${tally} (${view.votes.total} of ${trip.members.length} voted)`;
    if (me.role === "organizer" && !view.choice) {
      return [
        buttons(
          `${body}\n\nReady to lock one in? Everyone gets told what to book.`,
          ...result.plans.slice(0, 3).map((p): [string, string] => [`choose:${p.id}`, `Go with ${p.facts.letter}`]),
        ),
      ];
    }
    return [text(body)];
  }

  async function choose(contact: WaContact, trip: Trip, me: Member, planId: string): Promise<OutMessage[]> {
    if (me.role !== "organizer") return [text("Only the organizer can lock in a plan. Your vote counts toward it, though.")];
    const result = await store.getPlans(trip.id);
    if (!result?.plans.some((p) => p.id === planId)) return [text("Those plans have been replaced by newer ones. Reply PLANS to see the latest.")];
    await enforce(`choice:${trip.id}:h`, limits.choicePerTripHour, "Lots of plan changes this hour.");
    await store.setChoice(trip.id, planId);
    await store.saveWaContact(contact);
    await planChosen(trip.id);
    return [];
  }

  // ---------- Messages to the group ----------

  /**
   * Sends news to everyone on a trip who is on WhatsApp (except anyone who
   * replied STOP). Inside the 24-hour window they get the full messages;
   * outside it, the approved template if there is one, else nothing.
   */
  async function tellGroup(
    tripId: string,
    news: string,
    build: (trip: Trip, me: Member, wm: WaMember) => Promise<OutMessage[]>,
    only?: string[],
  ) {
    const trip = await store.getTrip(tripId);
    if (!trip) return { sent: 0 };
    let sent = 0;
    for (const wm of await store.waMembers(tripId)) {
      const me = trip.members.find((m) => m.id === wm.memberId);
      if (!me || wm.contact.optedOut || (only && !only.includes(me.id))) continue;
      try {
        if (inWindow(wm.contact)) {
          await sendAll(toOf(wm.contact), await build(trip, me, wm));
        } else if (deps.template) {
          await sender.send(toOf(wm.contact), {
            kind: "template",
            name: deps.template.name,
            language: deps.template.language,
            params: [firstName(me.name) ?? me.name, trip.title, news],
          });
        } else {
          continue;
        }
        sent++;
      } catch (err) {
        console.error(`WhatsApp: couldn't message a member of trip ${tripId}:`, err);
      }
    }
    return { sent };
  }

  async function plansReady(tripId: string) {
    const result = await store.getPlans(tripId);
    if (!result) return { sent: 0 };
    return tellGroup(tripId, `${result.plans.length} plans are ready to vote on`, (trip, me) =>
      plansMessages(trip, me, result, "Plans are ready! 🎉"),
    );
  }

  async function planChosen(tripId: string) {
    const [result, choice] = await Promise.all([store.getPlans(tripId), store.getChoice(tripId)]);
    const plan = choice && result?.plans.find((p) => p.id === choice.planId);
    if (!plan) return { sent: 0 };
    return tellGroup(tripId, `the group picked Plan ${plan.facts.letter} and it's time to book`, (trip, me) =>
      bookingMessages(trip, me, "It's decided! 🎉"),
    );
  }

  /**
   * Someone answered for the first time. The organizer hears about it when
   * that makes everyone, or when plans already exist (they may want new ones).
   */
  async function answered(tripId: string, memberId: string) {
    const trip = await store.getTrip(tripId);
    const organizer = trip?.members.find((m) => m.role === "organizer");
    if (!trip || !organizer || organizer.id === memberId) return { sent: 0 };
    const everyone = trip.members.every((m) => m.constraints);
    const hasPlans = Boolean(await store.getPlans(tripId));
    if (!everyone && !hasPlans) return { sent: 0 };
    const who = trip.members.find((m) => m.id === memberId)?.name ?? "Someone";
    const news = everyone ? "everyone has answered and it's time to get plans" : `${who} just answered`;
    return tellGroup(
      tripId,
      news,
      async (t) => [
        buttons(
          everyone && !hasPlans
            ? `Everyone has answered for *${t.title}* (${t.members.length} of ${t.members.length}). Ready for plans?`
            : `${who} just answered for *${t.title}*. Get new plans so they're included?`,
          ["cmd:make", "Get plans"],
          ["cmd:status", "Status"],
        ),
      ],
      [organizer.id],
    );
  }

  /** Daily reminders: answer the questions, or vote. At most one a day and three in all per person per trip. */
  async function nudge() {
    const candidates = await store.waNudgeCandidates();
    let sent = 0;
    for (const { tripId, memberId } of candidates) {
      try {
        const trip = await store.getTrip(tripId);
        const me = trip?.members.find((m) => m.id === memberId);
        const wm = (await store.waMembers(tripId)).find((w) => w.memberId === memberId);
        if (!trip || !me || !wm || wm.contact.optedOut) continue;
        const [result, choice, votes] = await Promise.all([store.getPlans(tripId), store.getChoice(tripId), store.getVotes(tripId)]);
        const kind = !me.constraints
          ? "answers"
          : result && !choice && !votes[me.id] && !result.cannotMake.includes(me.name)
            ? "vote"
            : null;
        if (!kind) continue;
        const contact = wm.contact;
        const name = firstName(me.name) ?? me.name;
        if (inWindow(contact)) {
          contact.state = { ...contact.state, tripId, memberId };
          const messages =
            kind === "answers"
              ? [askDates(contact, trip, `Hi ${name}! The group is still waiting on your answers for *${trip.title}*. It takes about a minute.`)]
              : await plansMessages(trip, me, result!, `Hi ${name}! These plans for *${trip.title}* are waiting for your vote.`);
          await sendAll(toOf(contact), messages);
          await store.saveWaContact(contact);
        } else if (deps.template) {
          await sender.send(toOf(contact), {
            kind: "template",
            name: deps.template.name,
            language: deps.template.language,
            params: [
              name,
              trip.title,
              kind === "answers" ? "the group still needs your dates, budget and home airport" : `${result!.plans.length} plans are waiting for your vote`,
            ],
          });
        } else {
          continue;
        }
        await store.noteWaNudge(tripId, memberId);
        sent++;
      } catch (err) {
        console.error(`WhatsApp: reminder for trip ${tripId} failed:`, err);
      }
    }
    return { checked: candidates.length, sent };
  }

  // ---------- Each incoming message ----------

  async function respond(contact: WaContact, m: Inbound): Promise<OutMessage[]> {
    const said = m.text;
    const id = m.replyId ?? "";
    const lower = said.toLowerCase().replace(/[^\p{L}\p{N}\s'?]/gu, " ").replace(/\s+/g, " ").trim();
    const command = id.startsWith("cmd:") ? id.slice(4) : COMMANDS[lower];

    if (command === "stop") {
      contact.optedOut = true;
      return [text("Done. I won't send updates or reminders. You can still message me anytime, and reply START to turn updates back on.")];
    }
    if (command === "start" && contact.optedOut) {
      contact.optedOut = false;
      return home(contact, "Updates are back on ✓");
    }

    // Pre-filled by the site: 'Connect me to "VEGAA" (code: k7m2qx9w)' and 'join "VEGAA" (trip: k7m2qx9wpd)'.
    const linkCode = said.match(/\bcode:\s*([a-z0-9]{8})\b/i)?.[1];
    if (linkCode) return connectWithCode(contact, linkCode);
    const joinCode = said.match(/\btrip:\s*([a-z0-9]{10})\b/i)?.[1] ?? said.match(/^join\s+([a-z0-9]{10})$/i)?.[1];
    if (joinCode) return startJoin(contact, joinCode);

    if (contact.state.ask === "join_name") {
      if (command === "cancel") {
        contact.state = {};
        return home(contact);
      }
      return finishJoin(contact, said, id);
    }

    if (id.startsWith("trip:")) contact.state = { tripId: id.slice(5) };
    const here = await current(contact);
    if (!here) return command === "help" ? [helpMessage(undefined, undefined)] : home(contact);
    const { trip, me } = here;

    if (id.startsWith("vote:")) return vote(contact, trip, me, id.slice(5));
    if (id.startsWith("choose:")) return choose(contact, trip, me, id.slice(7));
    if (id === "booked:flight" || id === "booked:stay") {
      const kind = id === "booked:flight" ? "flight" : "stay";
      const choice = await store.getChoice(trip.id);
      if (!choice) return [text("The organizer hasn't locked in a plan yet.")];
      if (kind === "stay" && me.role !== "organizer") return [text("The organizer books the stay for everyone.")];
      await enforce(`booked:${me.id}:h`, limits.bookingsPerMemberHour, "Lots of booking changes this hour.");
      await store.setBooked(trip.id, me.id, kind, true);
      return bookingMessages(trip, me, `Marked ${kind === "flight" ? "your flight" : "the stay"} as booked ✓`);
    }

    if (contact.state.ask && !command) return answer(contact, trip, me, said, id);
    if (contact.state.ask && command === "cancel") {
      contact.state = { tripId: trip.id, memberId: me.id };
      return [text("Okay, I've stopped asking. Reply CHANGE whenever you want to answer.")];
    }

    switch (command) {
      case "help":
        return [helpMessage(trip, me)];
      case "status":
        return [text(await statusText(trip))];
      case "plans": {
        const result = await store.getPlans(trip.id);
        return result ? plansMessages(trip, me, result) : [text(`No plans yet for *${trip.title}*.\n\n${await statusText(trip)}`)];
      }
      case "book":
        return bookingMessages(trip, me);
      case "change":
        return [askDates(contact, trip, "Let's update your answers.")];
      case "trip":
        return signInLink(trip, me);
      case "make":
        return makePlans(contact, trip, me);
      case "switch": {
        const trips = await store.waTrips(contact.id);
        if (trips.length < 2) return [text(`You're only on one trip on WhatsApp: *${trip.title}*.`)];
        const rows = [];
        for (const t of trips.slice(0, 10)) {
          const other = await store.getTrip(t.tripId);
          if (other) rows.push({ id: `trip:${other.id}`, title: other.title, description: `${other.destination.name}${other.id === trip.id ? " (now)" : ""}` });
        }
        return [{ kind: "list", text: "Which trip do you want to talk about?", button: "Pick a trip", rows }];
      }
      case "start":
        return home(contact, "Updates are already on.");
      case "cancel":
        return home(contact);
    }

    const letter = lower.match(/^(?:plan )?([a-c])$/)?.[1];
    if (letter) {
      const result = await store.getPlans(trip.id);
      const plan = result?.plans.find((p) => p.facts.letter.toLowerCase() === letter);
      if (plan) return vote(contact, trip, me, plan.id);
    }
    if (id.startsWith("trip:")) return home(contact, `Switched to *${trip.title}*.`);
    return home(contact, said ? "" : "I can only read text messages for now.");
  }

  /** Handles one incoming message: replies go back in order. Duplicate deliveries are ignored. */
  async function handle(m: Inbound) {
    if (!(await store.markWaSeen(m.messageId))) return;
    const contact: WaContact = (await store.findWaContact(m.from)) ?? { id: randomUUID(), state: {}, optedOut: false };
    if (m.from.userId) contact.userId = m.from.userId;
    if (m.from.phone) contact.phone = m.from.phone;
    if (m.profileName) contact.profileName = m.profileName;
    contact.lastInboundAt = new Date(Math.min(m.at, now())).toISOString();
    await store.saveWaContact(contact);
    let replies: OutMessage[];
    try {
      replies = await respond(contact, m);
    } catch (err) {
      if (err instanceof LimitReached) replies = [text(err.message)];
      else {
        console.error("WhatsApp: handling a message failed:", err);
        replies = [text("Sorry, something went wrong on my side. Try again in a minute.")];
      }
    }
    await store.saveWaContact(contact);
    await sendAll(toOf(contact), replies);
  }

  return { handle, plansReady, planChosen, answered, nudge };
}

import type { PlanTripResult } from "@tragent/agent";
import type { PayHandles } from "./payLinks.js";
import type { Constraints, Member, Money, Share, Trip } from "@tragent/shared";

const DAY_SECONDS = 86400;

export interface StoredExpense {
  id: string;
  tripId: string;
  payerId: string;
  description: string;
  amount: Money;
  shares: Share[];
  createdAt: string;
  /** The member who added it (may differ from who paid). */
  addedBy?: string;
}

/** Where someone is in the WhatsApp questions, and which trip they're talking about. */
export interface WaState {
  tripId?: string;
  memberId?: string;
  /** The question waiting for an answer. */
  ask?: "join_name" | "dates" | "budget" | "origin" | "must_haves";
  /** Answers so far; saved together after the last question. */
  draft?: { dateOptionIds?: string[]; budget?: number; origin?: string; mustHaves?: string[] };
  /** A trip they asked to join, waiting on the name to join as. */
  joinTripId?: string;
}

/** Someone who has messaged Tragent on WhatsApp. */
export interface WaContact {
  id: string;
  /** WhatsApp's business-scoped user id, e.g. "US.1349…" (present since April 2026). */
  userId?: string;
  /** Their number, digits only, when WhatsApp shares it. */
  phone?: string;
  profileName?: string;
  state: WaState;
  /** Tragent can send free-form messages for 24 hours after this. */
  lastInboundAt?: string;
  /** Replied STOP: no updates or reminders, only answers to their own messages. */
  optedOut: boolean;
}

/** A trip member who is connected on WhatsApp. */
export interface WaMember {
  memberId: string;
  contact: WaContact;
  nudges: number;
  nudgedAt?: string;
}

export type CodePurpose = "whatsapp" | "signin";

/** A payback someone already made, e.g. Sam paid Maya $310. */
export interface StoredPayment {
  id: string;
  tripId: string;
  from: string;
  to: string;
  amount: Money;
  createdAt: string;
}

/**
 * Storage the API needs. MemoryStore for development and tests;
 * PostgresStore (pgStore.ts) when DATABASE_URL points at Supabase.
 */
export interface Store {
  /** Shown on /health so you can tell whether the database is in use. */
  readonly kind: "memory" | "postgres";
  /** Saves a new trip with its organizer as the only member. */
  createTrip(trip: Trip, organizerTokenHash: string): Promise<void>;
  /** Finds a trip by its id or by the short code in its link. */
  getTrip(idOrCode: string): Promise<Trip | undefined>;
  addMember(tripId: string, member: Member, tokenHash: string): Promise<void>;
  /** Hashes of every sign-in token this member has (the first from joining, more from sign-in links). */
  getTokenHashes(tripId: string, memberId: string): Promise<string[]>;
  addToken(tripId: string, memberId: string, tokenHash: string): Promise<void>;
  /** One-time codes: connect WhatsApp to a member, or sign a WhatsApp member in on the site. */
  putCode(code: string, memberId: string, purpose: CodePurpose, expiresAt: string): Promise<void>;
  /** Uses up a code. Undefined if it doesn't exist, is for something else, or has expired. */
  takeCode(code: string, purpose: CodePurpose): Promise<{ tripId: string; memberId: string } | undefined>;
  findWaContact(ids: { userId?: string; phone?: string }): Promise<WaContact | undefined>;
  getWaContact(id: string): Promise<WaContact | undefined>;
  saveWaContact(contact: WaContact): Promise<void>;
  /** Connects a WhatsApp contact to a trip member (and away from anyone else on that trip). */
  linkWa(tripId: string, memberId: string, contactId: string): Promise<void>;
  waMembers(tripId: string): Promise<WaMember[]>;
  /** The trips a contact is on, most recently joined first. */
  waTrips(contactId: string): Promise<{ tripId: string; memberId: string }[]>;
  noteWaNudge(tripId: string, memberId: string): Promise<void>;
  /** Members on WhatsApp who could get a reminder now: under 3 so far, none in the last 20 hours. */
  waNudgeCandidates(): Promise<{ tripId: string; memberId: string }[]>;
  /** True the first time a WhatsApp message id is seen. */
  markWaSeen(messageId: string): Promise<boolean>;
  setConstraints(tripId: string, memberId: string, constraints: Constraints): Promise<void>;
  /** Saves a new round of plans; votes on the previous round are cleared. */
  setPlans(tripId: string, result: PlanTripResult): Promise<void>;
  getPlans(tripId: string): Promise<PlanTripResult | undefined>;
  setVote(tripId: string, memberId: string, planId: string): Promise<void>;
  /** memberId → planId for the latest round. */
  getVotes(tripId: string): Promise<Record<string, string>>;
  addExpense(expense: StoredExpense): Promise<void>;
  listExpenses(tripId: string): Promise<StoredExpense[]>;
  /** Returns false when there was no such expense on this trip. */
  deleteExpense(tripId: string, expenseId: string): Promise<boolean>;
  addPayment(payment: StoredPayment): Promise<void>;
  listPayments(tripId: string): Promise<StoredPayment[]>;
  deletePayment(tripId: string, paymentId: string): Promise<boolean>;
  /** Venmo / PayPal / Cash App handles, for pay-back links. */
  setPayHandles(tripId: string, memberId: string, handles: PayHandles): Promise<void>;
  getPayHandles(tripId: string): Promise<Record<string, PayHandles>>;
  /**
   * Counts one hit for `key` in the current fixed window of `windowSeconds`.
   * Returns the hit count so far in this window and seconds until it resets.
   */
  hit(key: string, windowSeconds: number): Promise<{ hits: number; resetIn: number }>;
  /** The plan the organizer locked in, if any. A new round of plans clears it. */
  setChoice(tripId: string, planId: string | null): Promise<void>;
  getChoice(tripId: string): Promise<Choice | null>;
  /** "I booked it": one per person per kind. */
  setBooked(tripId: string, memberId: string, kind: BookingKind, booked: boolean): Promise<void>;
  listBooked(tripId: string): Promise<{ memberId: string; kind: BookingKind }[]>;
  /** For /health: can we reach storage, and is every table there? Never includes secrets. */
  check(): Promise<StoreCheck>;
}

export type BookingKind = "flight" | "stay";

export interface Choice {
  planId: string;
  chosenAt: string;
}

export interface StoreCheck {
  ok: boolean;
  /** Tables the API needs that aren't in the database (a migration hasn't been run). */
  missing?: string[];
  /** Why the database couldn't be reached, e.g. "wrong password" or "host not found". */
  problem?: string;
}

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private trips = new Map<string, Trip>();
  private codes = new Map<string, string>();
  private tokens = new Map<string, string>();
  private plans = new Map<string, PlanTripResult>();
  private votes = new Map<string, Map<string, string>>();
  private expenses = new Map<string, StoredExpense[]>();
  private counters = new Map<string, number>();
  private choices = new Map<string, Choice>();
  private payments = new Map<string, StoredPayment[]>();
  private handles = new Map<string, Record<string, PayHandles>>();
  private booked = new Map<string, Set<string>>();
  private extraTokens = new Map<string, string[]>();
  private codesByValue = new Map<string, { tripId: string; memberId: string; purpose: CodePurpose; expiresAt: string }>();
  private contacts = new Map<string, WaContact>();
  /** `${tripId}:${memberId}` → WhatsApp link and reminders. */
  private waLinks = new Map<string, { contactId: string; nudges: number; nudgedAt?: string }>();
  private joinedAt = new Map<string, number>();
  private seen = new Set<string>();

  constructor(private readonly now: () => number = Date.now) {}

  async createTrip(trip: Trip, organizerTokenHash: string) {
    this.trips.set(trip.id, structuredClone(trip));
    if (trip.code) this.codes.set(trip.code, trip.id);
    const organizer = trip.members.find((m) => m.role === "organizer");
    if (organizer) {
      this.tokens.set(`${trip.id}:${organizer.id}`, organizerTokenHash);
      this.joinedAt.set(`${trip.id}:${organizer.id}`, this.now());
    }
  }

  async getTrip(idOrCode: string) {
    const trip = this.trips.get(idOrCode) ?? this.trips.get(this.codes.get(idOrCode) ?? "");
    return trip ? structuredClone(trip) : undefined;
  }

  async addMember(tripId: string, member: Member, tokenHash: string) {
    this.mustGet(tripId).members.push(structuredClone(member));
    this.tokens.set(`${tripId}:${member.id}`, tokenHash);
    this.joinedAt.set(`${tripId}:${member.id}`, this.now());
  }

  async getTokenHashes(tripId: string, memberId: string) {
    const key = `${tripId}:${memberId}`;
    const first = this.tokens.get(key);
    return first ? [first, ...(this.extraTokens.get(key) ?? [])] : [];
  }

  async addToken(tripId: string, memberId: string, tokenHash: string) {
    const key = `${tripId}:${memberId}`;
    this.extraTokens.set(key, [...(this.extraTokens.get(key) ?? []), tokenHash]);
  }

  async putCode(code: string, memberId: string, purpose: CodePurpose, expiresAt: string) {
    const tripId = [...this.trips.values()].find((t) => t.members.some((m) => m.id === memberId))?.id;
    if (tripId) this.codesByValue.set(code, { tripId, memberId, purpose, expiresAt });
  }

  async takeCode(code: string, purpose: CodePurpose) {
    const found = this.codesByValue.get(code);
    if (!found || found.purpose !== purpose) return undefined;
    this.codesByValue.delete(code);
    if (Date.parse(found.expiresAt) < this.now()) return undefined;
    return { tripId: found.tripId, memberId: found.memberId };
  }

  async findWaContact({ userId, phone }: { userId?: string; phone?: string }) {
    const all = [...this.contacts.values()];
    const match = (userId && all.find((c) => c.userId === userId)) || (phone && all.find((c) => c.phone === phone));
    return match ? structuredClone(match) : undefined;
  }

  async getWaContact(id: string) {
    const c = this.contacts.get(id);
    return c ? structuredClone(c) : undefined;
  }

  async saveWaContact(contact: WaContact) {
    const before = this.contacts.get(contact.id);
    this.contacts.set(contact.id, {
      ...structuredClone(contact),
      userId: contact.userId ?? before?.userId,
      phone: contact.phone ?? before?.phone,
    });
  }

  async linkWa(tripId: string, memberId: string, contactId: string) {
    for (const [key, link] of this.waLinks) {
      if (key.startsWith(`${tripId}:`) && link.contactId === contactId) this.waLinks.delete(key);
    }
    const key = `${tripId}:${memberId}`;
    this.waLinks.set(key, { nudges: 0, ...this.waLinks.get(key), contactId });
  }

  async waMembers(tripId: string) {
    const out: WaMember[] = [];
    for (const [key, link] of this.waLinks) {
      const [t, memberId] = key.split(":") as [string, string];
      const contact = this.contacts.get(link.contactId);
      if (t === tripId && contact) {
        out.push({ memberId, contact: structuredClone(contact), nudges: link.nudges, ...(link.nudgedAt ? { nudgedAt: link.nudgedAt } : {}) });
      }
    }
    return out;
  }

  async waTrips(contactId: string) {
    return [...this.waLinks]
      .filter(([, link]) => link.contactId === contactId)
      .map(([key]) => {
        const [tripId, memberId] = key.split(":") as [string, string];
        return { tripId, memberId, at: this.joinedAt.get(key) ?? 0 };
      })
      .sort((a, b) => b.at - a.at)
      .map(({ tripId, memberId }) => ({ tripId, memberId }));
  }

  async noteWaNudge(tripId: string, memberId: string) {
    const link = this.waLinks.get(`${tripId}:${memberId}`);
    if (link) Object.assign(link, { nudges: link.nudges + 1, nudgedAt: new Date(this.now()).toISOString() });
  }

  async waNudgeCandidates() {
    const now = this.now();
    return [...this.waLinks]
      .filter(([key, link]) => {
        const contact = this.contacts.get(link.contactId);
        const joined = this.joinedAt.get(key) ?? now;
        return (
          contact &&
          !contact.optedOut &&
          link.nudges < 3 &&
          (!link.nudgedAt || Date.parse(link.nudgedAt) < now - 20 * 3600_000) &&
          joined > now - 60 * DAY_SECONDS * 1000
        );
      })
      .map(([key]) => {
        const [tripId, memberId] = key.split(":") as [string, string];
        return { tripId, memberId };
      });
  }

  async markWaSeen(messageId: string) {
    if (this.seen.has(messageId)) return false;
    this.seen.add(messageId);
    return true;
  }

  async setConstraints(tripId: string, memberId: string, constraints: Constraints) {
    const member = this.mustGet(tripId).members.find((m) => m.id === memberId);
    if (member) member.constraints = structuredClone(constraints);
  }

  async setPlans(tripId: string, result: PlanTripResult) {
    this.plans.set(tripId, structuredClone(result));
    this.votes.set(tripId, new Map());
    this.choices.delete(tripId);
  }

  async setChoice(tripId: string, planId: string | null) {
    if (planId) this.choices.set(tripId, { planId, chosenAt: new Date(this.now()).toISOString() });
    else this.choices.delete(tripId);
  }

  async getChoice(tripId: string) {
    return this.choices.get(tripId) ?? null;
  }

  async setBooked(tripId: string, memberId: string, kind: BookingKind, booked: boolean) {
    const set = this.booked.get(tripId) ?? new Set<string>();
    const key = `${memberId}:${kind}`;
    if (booked) set.add(key);
    else set.delete(key);
    this.booked.set(tripId, set);
  }

  async listBooked(tripId: string) {
    return [...(this.booked.get(tripId) ?? [])].map((key) => {
      const [memberId, kind] = key.split(":") as [string, BookingKind];
      return { memberId, kind };
    });
  }

  async getPlans(tripId: string) {
    const result = this.plans.get(tripId);
    return result ? structuredClone(result) : undefined;
  }

  async setVote(tripId: string, memberId: string, planId: string) {
    const votes = this.votes.get(tripId) ?? new Map<string, string>();
    votes.set(memberId, planId);
    this.votes.set(tripId, votes);
  }

  async getVotes(tripId: string) {
    return Object.fromEntries(this.votes.get(tripId) ?? []);
  }

  async addExpense(expense: StoredExpense) {
    const list = this.expenses.get(expense.tripId) ?? [];
    list.push(structuredClone(expense));
    this.expenses.set(expense.tripId, list);
  }

  async listExpenses(tripId: string) {
    return structuredClone(this.expenses.get(tripId) ?? []);
  }

  async deleteExpense(tripId: string, expenseId: string) {
    const list = this.expenses.get(tripId) ?? [];
    const next = list.filter((e) => e.id !== expenseId);
    this.expenses.set(tripId, next);
    return next.length !== list.length;
  }

  async addPayment(payment: StoredPayment) {
    const list = this.payments.get(payment.tripId) ?? [];
    list.push(structuredClone(payment));
    this.payments.set(payment.tripId, list);
  }

  async listPayments(tripId: string) {
    return structuredClone(this.payments.get(tripId) ?? []);
  }

  async setPayHandles(tripId: string, memberId: string, handles: PayHandles) {
    this.handles.set(tripId, { ...(this.handles.get(tripId) ?? {}), [memberId]: { ...handles } });
  }

  async getPayHandles(tripId: string) {
    return structuredClone(this.handles.get(tripId) ?? {});
  }

  async deletePayment(tripId: string, paymentId: string) {
    const list = this.payments.get(tripId) ?? [];
    const next = list.filter((p) => p.id !== paymentId);
    this.payments.set(tripId, next);
    return next.length !== list.length;
  }

  async hit(key: string, windowSeconds: number) {
    const nowSec = this.now() / 1000;
    const windowStart = Math.floor(nowSec / windowSeconds) * windowSeconds;
    const k = `${key}@${windowStart}`;
    const hits = (this.counters.get(k) ?? 0) + 1;
    this.counters.set(k, hits);
    if (this.counters.size > 10_000) {
      // Drop counters from finished windows.
      for (const existing of this.counters.keys()) {
        const start = Number(existing.slice(existing.lastIndexOf("@") + 1));
        if (start + DAY_SECONDS < nowSec) this.counters.delete(existing);
      }
    }
    return { hits, resetIn: Math.ceil(windowStart + windowSeconds - nowSec) };
  }

  async check(): Promise<StoreCheck> {
    return { ok: true };
  }

  private mustGet(tripId: string) {
    const trip = this.trips.get(tripId);
    if (!trip) throw new Error(`No trip ${tripId}`);
    return trip;
  }
}

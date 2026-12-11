import type { PlanTripResult } from "@tragent/agent";
import type { Money, Share, Trip } from "@tragent/shared";

export interface StoredExpense {
  id: string;
  tripId: string;
  payerId: string;
  description: string;
  amount: Money;
  shares: Share[];
  createdAt: string;
}

/**
 * Storage the API needs. MemoryStore is for development and tests;
 * a Supabase-backed store using supabase/migrations comes next.
 */
export interface Store {
  createTrip(trip: Trip): Promise<void>;
  getTrip(id: string): Promise<Trip | undefined>;
  saveTrip(trip: Trip): Promise<void>;
  setPlans(tripId: string, result: PlanTripResult): Promise<void>;
  getPlans(tripId: string): Promise<PlanTripResult | undefined>;
  /** One vote per member; returns the tally by plan id. */
  setVote(tripId: string, memberId: string, planId: string): Promise<Record<string, number>>;
  addExpense(expense: StoredExpense): Promise<void>;
  listExpenses(tripId: string): Promise<StoredExpense[]>;
}

export class MemoryStore implements Store {
  private trips = new Map<string, Trip>();
  private plans = new Map<string, PlanTripResult>();
  private votes = new Map<string, Map<string, string>>();
  private expenses = new Map<string, StoredExpense[]>();

  async createTrip(trip: Trip) {
    this.trips.set(trip.id, structuredClone(trip));
  }

  async getTrip(id: string) {
    const trip = this.trips.get(id);
    return trip ? structuredClone(trip) : undefined;
  }

  async saveTrip(trip: Trip) {
    this.trips.set(trip.id, structuredClone(trip));
  }

  async setPlans(tripId: string, result: PlanTripResult) {
    this.plans.set(tripId, structuredClone(result));
    this.votes.set(tripId, new Map()); // a new round of plans starts a new vote
  }

  async getPlans(tripId: string) {
    const result = this.plans.get(tripId);
    return result ? structuredClone(result) : undefined;
  }

  async setVote(tripId: string, memberId: string, planId: string) {
    const votes = this.votes.get(tripId) ?? new Map<string, string>();
    votes.set(memberId, planId);
    this.votes.set(tripId, votes);
    const tally: Record<string, number> = {};
    for (const p of votes.values()) tally[p] = (tally[p] ?? 0) + 1;
    return tally;
  }

  async addExpense(expense: StoredExpense) {
    const list = this.expenses.get(expense.tripId) ?? [];
    list.push(structuredClone(expense));
    this.expenses.set(expense.tripId, list);
  }

  async listExpenses(tripId: string) {
    return structuredClone(this.expenses.get(tripId) ?? []);
  }
}

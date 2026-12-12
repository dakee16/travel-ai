/**
 * How often people can do things. Generous for a real group planning a trip,
 * tight enough that a script can't run up Claude and Duffel bills.
 * Each rule counts hits per key in a fixed window.
 */
export interface Rule {
  limit: number;
  /** Window length in seconds. */
  window: number;
}

export const HOUR = 3600;
/** People on one trip, for now. */
export const MAX_MEMBERS = 30;
export const DAY = 86400;

export const DEFAULT_LIMITS = {
  /** New trips from one network. */
  createTripPerIpHour: { limit: 10, window: HOUR },
  createTripPerIpDay: { limit: 30, window: DAY },
  /** People joining: per network, and per trip. */
  joinPerIpHour: { limit: 30, window: HOUR },
  joinPerTripHour: { limit: 40, window: HOUR },
  /** Saving answers, voting, adding expenses: per person. */
  answersPerMemberHour: { limit: 30, window: HOUR },
  votesPerMemberHour: { limit: 60, window: HOUR },
  expensesPerMemberHour: { limit: 60, window: HOUR },
  /** Locking in a plan (organizer) and ticking off bookings (everyone). */
  choicePerTripHour: { limit: 30, window: HOUR },
  bookingsPerMemberHour: { limit: 60, window: HOUR },
  /** The planner costs money on every run (Claude + flight searches). */
  plansPerTripHour: { limit: 5, window: HOUR },
  plansPerTripDay: { limit: 15, window: DAY },
  plansPerIpDay: { limit: 20, window: DAY },
  /** Safety net on total spend: planner runs across everyone, per day. */
  plansGlobalDay: { limit: 200, window: DAY },
} satisfies Record<string, Rule>;

export type Limits = typeof DEFAULT_LIMITS;

/** Limits with the daily planner cap taken from IKO_MAX_PLAN_RUNS_PER_DAY when set (the old TRAGENT_ name still works). */
export function limitsFromEnv(): Limits {
  const cap = Number(process.env.IKO_MAX_PLAN_RUNS_PER_DAY ?? process.env.TRAGENT_MAX_PLAN_RUNS_PER_DAY);
  return Number.isInteger(cap) && cap > 0 ? { ...DEFAULT_LIMITS, plansGlobalDay: { limit: cap, window: DAY } } : DEFAULT_LIMITS;
}

/** "a minute", "12 minutes", "3 hours". */
export function waitText(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return minutes === 1 ? "a minute" : `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "an hour" : `${hours} hours`;
}

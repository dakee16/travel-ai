import { z } from "zod";

export const iataCode = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter airport code, like JFK");

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const moneySchema = z.object({
  amount: z.number().int(),
  currency: z.string().length(3),
});

export const mustHaveSchema = z.enum(["beach", "pool", "nightlife", "quiet", "own_bed", "nonstop"]);
export type MustHave = z.infer<typeof mustHaveSchema>;

export const dateOptionSchema = z
  .object({ id: z.string(), start: isoDate, end: isoDate })
  .refine((d) => d.end > d.start, "The trip has to end after it starts");
export type DateOption = z.infer<typeof dateOptionSchema>;

export const destinationSchema = z.object({
  name: z.string().min(1),
  airport: iataCode,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  searchRadiusKm: z.number().positive().default(15),
  /** Estimated food and activities per person per day, used for "all in" estimates. */
  dailyExtrasPerPerson: moneySchema.default({ amount: 10000, currency: "USD" }),
});
export type Destination = z.infer<typeof destinationSchema>;

/**
 * What each person tells Tragent. The budget is private: it is never
 * returned by the API, shown to the group, or sent to the language model.
 */
export const constraintsSchema = z.object({
  dateOptionIds: z.array(z.string()).min(1, "Pick at least one date option"),
  budget: moneySchema,
  origin: iataCode,
  mustHaves: z.array(mustHaveSchema).default([]),
});
export type Constraints = z.infer<typeof constraintsSchema>;

export const memberSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  role: z.enum(["organizer", "member"]),
  constraints: constraintsSchema.optional(),
});
export type Member = z.infer<typeof memberSchema>;

/** A member who has answered, so the planner can use their constraints. */
export type Traveler = Member & { constraints: Constraints };

export const tripSchema = z.object({
  id: z.string(),
  /** Short code in the shareable trip link, e.g. tragent.app/t/k7m2qx9wpd. */
  code: z.string().optional(),
  title: z.string().min(1),
  kind: z.enum(["friends", "offsite"]).default("friends"),
  currency: z.string().length(3).default("USD"),
  destination: destinationSchema,
  dateOptions: z.array(dateOptionSchema).min(1),
  members: z.array(memberSchema),
});
export type Trip = z.infer<typeof tripSchema>;

export function isTraveler(m: Member): m is Traveler {
  return m.constraints !== undefined;
}

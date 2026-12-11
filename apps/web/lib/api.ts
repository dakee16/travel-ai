import type { Constraints, PublicPlan } from "@tragent/shared";
import type { Sources } from "./sources";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/+$/, "");

export interface PublicTrip {
  id: string;
  code: string;
  title: string;
  kind: "friends" | "offsite";
  currency: string;
  destination: { name: string; airport: string };
  dateOptions: { id: string; start: string; end: string; label: string }[];
  members: { id: string; name: string; role: "organizer" | "member"; hasAnswered: boolean }[];
}

export interface Me {
  id: string;
  name: string;
  role: "organizer" | "member";
  constraints: Constraints | null;
  vote: string | null;
  /** How this person likes to be paid back. Missing on older API versions. */
  payHandles?: PayHandles;
  /** Whether this person's WhatsApp is connected to the trip. */
  whatsapp?: { connected: boolean };
}

export interface WhatsAppInfo {
  available: boolean;
  /** The number to message, digits only. */
  number?: string;
}

export interface PayHandles {
  venmo?: string;
  paypal?: string;
  cashapp?: string;
}

export interface Votes {
  tally: Record<string, number>;
  total: number;
  mine: string | null;
}

export interface PlansResult {
  dateOption: { id: string; start: string; end: string };
  dates: string;
  cannotMake: string[];
  plans: PublicPlan[];
  warnings: string[];
  provider: string;
  /** Where the prices came from; missing on rounds made before it existed. */
  sources?: Sources;
  votes: Votes;
  /** The plan the organizer locked in. */
  choice?: { planId: string; chosenAt: string } | null;
}

export interface FlightToBook {
  origin: string;
  travelers: number;
  depart: string;
  arrive: string;
  nonstop: boolean;
  price: string;
  carrier: string;
  url: string;
}

export type BookingView =
  | { chosen: null }
  | {
      chosen: { planId: string; letter: string; stayName: string; dates: string; chosenAt: string };
      stayBooker: { memberId: string; name: string } | null;
      stay: { guests: number; rooms: number; links: { direct?: string; booking: string; airbnb: string } };
      group: { memberId: string; name: string; role: "organizer" | "member"; going: boolean; flightBooked: boolean; stayBooked?: boolean }[];
      mine: { flight: FlightToBook | null; flightBooked: boolean; isStayBooker: boolean; stayBooked: boolean } | null;
    };

export interface Person {
  id: string;
  name: string;
}

export interface ExpensesView {
  expenses: {
    id: string;
    description: string;
    amount: { amount: number; currency: string };
    formatted: string;
    payer: Person;
    addedBy: Person | null;
    shares: { memberId: string; name: string; formatted: string }[];
    createdAt: string;
    canDelete: boolean;
  }[];
  payments: { id: string; from: Person; to: Person; formatted: string; createdAt: string; canDelete: boolean }[];
}

export interface BalancesView {
  total: { amount: number; currency: string };
  totalFormatted: string;
  me: { amount: number; formatted: string; owes: boolean; even: boolean };
  balances: { memberId: string; name: string; amount: number; formatted: string; owes: boolean }[];
  transfers: {
    from: string;
    to: string;
    fromName: string;
    toName: string;
    amount: { amount: number; currency: string };
    formatted: string;
    involvesMe: boolean;
    /** Only on rows where you're the one paying: apps opened with the amount filled in. */
    payLinks?: { venmo?: string; paypal?: string; cashapp?: string };
  }[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch (err) {
    console.error(`Tragent: request to ${API_URL}${path} failed`, err);
    const misconfigured = API_URL.includes("localhost") && !["localhost", "127.0.0.1"].includes(window.location.hostname);
    throw new ApiError(
      0,
      misconfigured
        ? "This site isn't connected to the Tragent API yet (NEXT_PUBLIC_API_URL wasn't set when it was built)."
        : "Can't reach Tragent right now. Check your connection and try again.",
    );
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new ApiError(res.status, data.message ?? "Something went wrong. Try again.");
  return data as T;
}

export interface NewTrip {
  title: string;
  organizerName: string;
  destination: { name: string; airport: string; latitude: number; longitude: number };
  dateOptions: { start: string; end: string }[];
}

export const api = {
  createTrip: (body: NewTrip) =>
    request<{ trip: PublicTrip; memberId: string; token: string }>("/trips", { method: "POST", body }),
  getTrip: (code: string) => request<PublicTrip>(`/trips/${encodeURIComponent(code)}`),
  join: (code: string, name: string) =>
    request<{ memberId: string; token: string }>(`/trips/${encodeURIComponent(code)}/members`, { method: "POST", body: { name } }),
  me: (code: string, token: string) => request<Me>(`/trips/${encodeURIComponent(code)}/me`, { token }),
  saveAnswers: (code: string, token: string, constraints: Constraints) =>
    request<void>(`/trips/${encodeURIComponent(code)}/me/constraints`, { method: "PUT", token, body: constraints }),
  getPlans: (code: string, token?: string) => request<PlansResult | null>(`/trips/${encodeURIComponent(code)}/plans`, { token }),
  makePlans: (code: string, token: string) =>
    request<PlansResult>(`/trips/${encodeURIComponent(code)}/plans`, { method: "POST", token }),
  choose: (code: string, token: string, planId: string | null) =>
    request<BookingView>(`/trips/${encodeURIComponent(code)}/choice`, { method: "POST", token, body: { planId } }),
  booking: (code: string, token?: string) => request<BookingView>(`/trips/${encodeURIComponent(code)}/booking`, { token }),
  setBooked: (code: string, token: string, kind: "flight" | "stay", booked: boolean) =>
    request<BookingView>(`/trips/${encodeURIComponent(code)}/me/booked/${kind}`, { method: "PUT", token, body: { booked } }),
  expenses: (code: string, token: string) => request<ExpensesView>(`/trips/${encodeURIComponent(code)}/expenses`, { token }),
  balances: (code: string, token: string) => request<BalancesView>(`/trips/${encodeURIComponent(code)}/balances`, { token }),
  addExpense: (code: string, token: string, body: { description: string; amount: string; payerId: string; splitAmong: string[] }) =>
    request<{ id: string }>(`/trips/${encodeURIComponent(code)}/expenses`, { method: "POST", token, body }),
  deleteExpense: (code: string, token: string, id: string) =>
    request<void>(`/trips/${encodeURIComponent(code)}/expenses/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  addPayment: (code: string, token: string, toMemberId: string, amount: string) =>
    request<{ id: string }>(`/trips/${encodeURIComponent(code)}/payments`, { method: "POST", token, body: { toMemberId, amount } }),
  deletePayment: (code: string, token: string, id: string) =>
    request<void>(`/trips/${encodeURIComponent(code)}/payments/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  setPayHandles: (code: string, token: string, handles: PayHandles) =>
    request<{ payHandles: PayHandles }>(`/trips/${encodeURIComponent(code)}/me/pay-handles`, { method: "PUT", token, body: handles }),
  whatsapp: () => request<WhatsAppInfo>("/whatsapp"),
  whatsappLink: (code: string, token: string) =>
    request<{ url: string }>(`/trips/${encodeURIComponent(code)}/me/whatsapp`, { method: "POST", token }),
  signIn: (code: string, signinCode: string) =>
    request<{ memberId: string; token: string }>(`/trips/${encodeURIComponent(code)}/signin`, { method: "POST", body: { code: signinCode } }),
  vote: (code: string, token: string, planId: string) =>
    request<Votes>(`/trips/${encodeURIComponent(code)}/me/vote`, { method: "PUT", token, body: { planId } }),
};

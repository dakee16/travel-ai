import type { PlanTripResult } from "@tragent/agent";
import type { Constraints, DateOption, Member, PublicPlan, Trip } from "@tragent/shared";
import type { PayHandles } from "./payLinks.js";
import type { BookingKind, Choice, Store, StoreCheck, StoredExpense, StoredPayment } from "./store.js";

/** The slice of a Postgres client we use: node-postgres and PGlite both fit. */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Runs fn inside one transaction. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

/**
 * Migrations from 0003 on are idempotent, and the API applies them itself on
 * its first database call, so a deploy never waits on someone running SQL.
 * Keep these in step with supabase/migrations/0003+ (a test checks they match).
 */
export const AUTO_MIGRATIONS: { name: string; statements: string[] }[] = [
  {
    name: "0003_rate_limits",
    statements: [
      `create table if not exists public.rate_limits (
         key text not null, window_start timestamptz not null, hits int not null default 1,
         primary key (key, window_start))`,
      `alter table public.rate_limits enable row level security`,
      `create index if not exists rate_limits_window_start_idx on public.rate_limits (window_start)`,
    ],
  },
  {
    name: "0004_choice_and_bookings",
    statements: [
      `alter table public.trips add column if not exists chosen_plan_id uuid references public.plans (id) on delete set null`,
      `alter table public.trips add column if not exists chosen_at timestamptz`,
      `create unique index if not exists bookings_one_per_member_kind on public.bookings (trip_id, trip_member_id, kind)`,
    ],
  },
  {
    name: "0005_expense_added_by",
    statements: [
      `alter table public.expenses add column if not exists added_by uuid references public.trip_members (id) on delete set null`,
    ],
  },
  {
    name: "0006_pay_handles",
    statements: [`alter table public.trip_members add column if not exists pay_handles jsonb not null default '{}'`],
  },
];

/** Tables the API uses, and the migration that creates each. rate_limits is created on demand. */
const REQUIRED_TABLES = [
  { table: "trips", migration: "0001" },
  { table: "trip_members", migration: "0001" },
  { table: "member_constraints", migration: "0001" },
  { table: "plans", migration: "0001" },
  { table: "votes", migration: "0001" },
  { table: "expenses", migration: "0001" },
  { table: "member_tokens", migration: "0002" },
  { table: "plan_rounds", migration: "0002" },
];

/** A database error in plain words, without hosts, users or passwords. */
export function describeDbError(err: unknown): string {
  const e = err as { code?: string; message?: string };
  switch (e.code) {
    case "28P01":
      return "wrong database password in DATABASE_URL";
    case "28000":
      return "database user not allowed (check the user in DATABASE_URL)";
    case "3D000":
      return "database name in DATABASE_URL doesn't exist";
    case "ENOTFOUND":
      return "database host not found (check the host in DATABASE_URL)";
    case "ECONNREFUSED":
    case "ETIMEDOUT":
      return "database refused or timed out (check the host and port in DATABASE_URL)";
    case "XX000":
      return /tenant|user not found/i.test(e.message ?? "")
        ? "Supabase pooler doesn't recognise the user (use the user from the pooler connection string)"
        : "database internal error";
    default:
      return e.code ? `database error ${e.code}` : "couldn't connect to the database";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface TripRow {
  id: string;
  join_code: string;
  title: string;
  kind: Trip["kind"];
  currency: string;
  destination: Trip["destination"];
  date_options: DateOption[];
}

interface MemberRow {
  id: string;
  display_name: string;
  role: Member["role"];
  date_option_ids: string[] | null;
  budget_minor: string | number | null;
  budget_currency: string | null;
  origin: string | null;
  must_haves: string[] | null;
}

interface PlanRow {
  id: string;
  letter: string;
  facts: PublicPlan["facts"];
  why: string;
  tradeoff: string;
  written_by: PublicPlan["writtenBy"];
  per_person_minor: string | number;
  currency: string;
  prices_checked_at: Date | string;
  links: PublicPlan["links"];
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();

/** Stores trips in the Supabase schema (supabase/migrations), connected as the service role. */
export class PostgresStore implements Store {
  readonly kind = "postgres" as const;
  private ready: Promise<void> | undefined;

  constructor(private readonly db: Db) {}

  /** Applies AUTO_MIGRATIONS once per process; retried on the next call if it fails. */
  private ensureSchema(): Promise<void> {
    this.ready ??= (async () => {
      for (const m of AUTO_MIGRATIONS) for (const statement of m.statements) await this.db.query(statement);
    })().catch((err) => {
      this.ready = undefined;
      throw err;
    });
    return this.ready;
  }

  async createTrip(trip: Trip, organizerTokenHash: string) {
    const organizer = trip.members.find((m) => m.role === "organizer");
    if (!organizer) throw new Error("A trip needs an organizer");
    await this.db.transaction(async (tx) => {
      await tx.query(
        `insert into trips (id, join_code, title, kind, currency, destination, date_options)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [trip.id, trip.code, trip.title, trip.kind, trip.currency, JSON.stringify(trip.destination), JSON.stringify(trip.dateOptions)],
      );
      await this.insertMember(tx, trip.id, organizer, organizerTokenHash);
    });
  }

  async getTrip(idOrCode: string) {
    const column = UUID.test(idOrCode) ? "id" : "join_code";
    const { rows } = await this.db.query<TripRow>(
      `select id, join_code, title, kind, currency, destination, date_options from trips where ${column} = $1`,
      [idOrCode],
    );
    const row = rows[0];
    if (!row) return undefined;
    const members = await this.db.query<MemberRow>(
      `select m.id, m.display_name, m.role, c.date_option_ids, c.budget_minor, c.budget_currency, c.origin, c.must_haves
       from trip_members m left join member_constraints c on c.trip_member_id = m.id
       where m.trip_id = $1 order by m.joined_at, m.id`,
      [row.id],
    );
    return {
      id: row.id,
      code: row.join_code,
      title: row.title,
      kind: row.kind,
      currency: row.currency.trim(),
      destination: row.destination,
      dateOptions: row.date_options,
      members: members.rows.map((m): Member => ({
        id: m.id,
        name: m.display_name,
        role: m.role,
        constraints:
          m.date_option_ids && m.origin && m.budget_currency
            ? {
                dateOptionIds: m.date_option_ids,
                budget: { amount: Number(m.budget_minor), currency: m.budget_currency.trim() },
                origin: m.origin.trim(),
                mustHaves: (m.must_haves ?? []) as Constraints["mustHaves"],
              }
            : undefined,
      })),
    };
  }

  async addMember(tripId: string, member: Member, tokenHash: string) {
    await this.db.transaction((tx) => this.insertMember(tx, tripId, member, tokenHash));
  }

  async getTokenHash(tripId: string, memberId: string) {
    const { rows } = await this.db.query<{ token_hash: string }>(
      `select t.token_hash from member_tokens t join trip_members m on m.id = t.trip_member_id
       where m.trip_id = $1 and m.id = $2`,
      [tripId, memberId],
    );
    return rows[0]?.token_hash;
  }

  async setConstraints(tripId: string, memberId: string, c: Constraints) {
    await this.db.query(
      `insert into member_constraints (trip_member_id, date_option_ids, budget_minor, budget_currency, origin, must_haves, updated_at)
       select id, $3, $4, $5, $6, $7, now() from trip_members where trip_id = $1 and id = $2
       on conflict (trip_member_id) do update set
         date_option_ids = excluded.date_option_ids, budget_minor = excluded.budget_minor,
         budget_currency = excluded.budget_currency, origin = excluded.origin,
         must_haves = excluded.must_haves, updated_at = now()`,
      [tripId, memberId, c.dateOptionIds, c.budget.amount, c.budget.currency, c.origin, c.mustHaves],
    );
  }

  async setPlans(tripId: string, result: PlanTripResult) {
    await this.ensureSchema();
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ round: number }>(
        `select coalesce(max(round), 0) + 1 as round from plan_rounds where trip_id = $1`,
        [tripId],
      );
      const round = Number(rows[0]!.round);
      await tx.query(`delete from votes where trip_id = $1`, [tripId]);
      await tx.query(`update trips set chosen_plan_id = null, chosen_at = null where id = $1`, [tripId]);
      await tx.query(
        `insert into plan_rounds (trip_id, round, date_option_id, summary) values ($1, $2, $3, $4)`,
        [
          tripId,
          round,
          result.dateOption.id,
          JSON.stringify({ dateOption: result.dateOption, dates: result.dates, cannotMake: result.cannotMake, warnings: result.warnings, provider: result.provider, sources: result.sources }),
        ],
      );
      for (const p of result.plans) {
        await tx.query(
          `insert into plans (id, trip_id, round, letter, role, facts, why, tradeoff, written_by,
                              per_person_minor, currency, prices_checked_at, links)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [p.id, tripId, round, p.facts.letter, p.facts.role, JSON.stringify(p.facts), p.why, p.tradeoff, p.writtenBy,
           p.perPerson.amount, p.perPerson.currency, p.pricesCheckedAt, JSON.stringify(p.links)],
        );
      }
    });
  }

  async getPlans(tripId: string): Promise<PlanTripResult | undefined> {
    const rounds = await this.db.query<{ round: number; summary: Omit<PlanTripResult, "plans"> }>(
      `select round, summary from plan_rounds where trip_id = $1 order by round desc limit 1`,
      [tripId],
    );
    const latest = rounds.rows[0];
    if (!latest) return undefined;
    const plans = await this.db.query<PlanRow>(
      `select id, letter, facts, why, tradeoff, written_by, per_person_minor, currency, prices_checked_at, links
       from plans where trip_id = $1 and round = $2 order by letter`,
      [tripId, latest.round],
    );
    return {
      ...latest.summary,
      plans: plans.rows.map((p) => ({
        id: p.id,
        facts: p.facts,
        why: p.why,
        tradeoff: p.tradeoff,
        writtenBy: p.written_by,
        perPerson: { amount: Number(p.per_person_minor), currency: p.currency.trim() },
        links: p.links,
        pricesCheckedAt: iso(p.prices_checked_at),
      })),
    };
  }

  async setVote(tripId: string, memberId: string, planId: string) {
    await this.db.query(
      `insert into votes (trip_id, trip_member_id, plan_id) values ($1, $2, $3)
       on conflict (trip_id, trip_member_id) do update set plan_id = excluded.plan_id, voted_at = now()`,
      [tripId, memberId, planId],
    );
  }

  async getVotes(tripId: string) {
    const { rows } = await this.db.query<{ trip_member_id: string; plan_id: string }>(
      `select trip_member_id, plan_id from votes where trip_id = $1`,
      [tripId],
    );
    return Object.fromEntries(rows.map((r) => [r.trip_member_id, r.plan_id]));
  }

  async addExpense(e: StoredExpense) {
    await this.ensureSchema();
    await this.db.transaction(async (tx) => {
      await tx.query(
        `insert into expenses (id, trip_id, payer_id, description, amount_minor, currency, created_at, added_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [e.id, e.tripId, e.payerId, e.description, e.amount.amount, e.amount.currency, e.createdAt, e.addedBy ?? null],
      );
      for (const s of e.shares) {
        await tx.query(
          `insert into expense_shares (expense_id, trip_member_id, amount_minor) values ($1, $2, $3)`,
          [e.id, s.memberId, s.amount.amount],
        );
      }
    });
  }

  async listExpenses(tripId: string): Promise<StoredExpense[]> {
    await this.ensureSchema();
    const { rows } = await this.db.query<{
      id: string;
      payer_id: string;
      added_by: string | null;
      description: string;
      amount_minor: string | number;
      currency: string;
      created_at: Date | string;
      shares: { memberId: string; amount: number }[];
    }>(
      `select e.id, e.payer_id, e.added_by, e.description, e.amount_minor, e.currency, e.created_at,
              coalesce(json_agg(json_build_object('memberId', s.trip_member_id, 'amount', s.amount_minor))
                       filter (where s.expense_id is not null), '[]') as shares
       from expenses e left join expense_shares s on s.expense_id = e.id
       where e.trip_id = $1 group by e.id order by e.created_at, e.id`,
      [tripId],
    );
    return rows.map((r) => {
      const currency = r.currency.trim();
      return {
        id: r.id,
        tripId,
        payerId: r.payer_id,
        description: r.description,
        amount: { amount: Number(r.amount_minor), currency },
        shares: r.shares.map((s) => ({ memberId: s.memberId, amount: { amount: Number(s.amount), currency } })),
        createdAt: iso(r.created_at),
        ...(r.added_by ? { addedBy: r.added_by } : {}),
      };
    });
  }

  async deleteExpense(tripId: string, expenseId: string) {
    if (!UUID.test(expenseId)) return false;
    const { rows } = await this.db.query(`delete from expenses where trip_id = $1 and id = $2 returning id`, [tripId, expenseId]);
    return rows.length > 0;
  }

  async addPayment(p: StoredPayment) {
    await this.db.query(
      `insert into settlements (id, trip_id, from_member, to_member, amount_minor, currency, paid_at, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [p.id, p.tripId, p.from, p.to, p.amount.amount, p.amount.currency, p.createdAt],
    );
  }

  async listPayments(tripId: string): Promise<StoredPayment[]> {
    const { rows } = await this.db.query<{
      id: string;
      from_member: string;
      to_member: string;
      amount_minor: string | number;
      currency: string;
      paid_at: Date | string;
    }>(
      `select id, from_member, to_member, amount_minor, currency, paid_at from settlements
       where trip_id = $1 and paid_at is not null order by paid_at, id`,
      [tripId],
    );
    return rows.map((r) => ({
      id: r.id,
      tripId,
      from: r.from_member,
      to: r.to_member,
      amount: { amount: Number(r.amount_minor), currency: r.currency.trim() },
      createdAt: iso(r.paid_at),
    }));
  }

  async setPayHandles(tripId: string, memberId: string, handles: PayHandles) {
    await this.ensureSchema();
    await this.db.query(`update trip_members set pay_handles = $3 where trip_id = $1 and id = $2`, [
      tripId,
      memberId,
      JSON.stringify(handles),
    ]);
  }

  async getPayHandles(tripId: string) {
    await this.ensureSchema();
    const { rows } = await this.db.query<{ id: string; pay_handles: PayHandles }>(
      `select id, pay_handles from trip_members where trip_id = $1`,
      [tripId],
    );
    return Object.fromEntries(rows.filter((r) => Object.keys(r.pay_handles ?? {}).length).map((r) => [r.id, r.pay_handles]));
  }

  async deletePayment(tripId: string, paymentId: string) {
    if (!UUID.test(paymentId)) return false;
    const { rows } = await this.db.query(`delete from settlements where trip_id = $1 and id = $2 returning id`, [tripId, paymentId]);
    return rows.length > 0;
  }

  async hit(key: string, windowSeconds: number): Promise<{ hits: number; resetIn: number }> {
    await this.ensureSchema();
    return this.countHit(key, windowSeconds);
  }

  private async countHit(key: string, windowSeconds: number) {
    const { rows } = await this.db.query<{ hits: number; reset_in: number }>(
      `insert into rate_limits (key, window_start, hits)
       values ($1, to_timestamp(floor(extract(epoch from now()) / $2) * $2), 1)
       on conflict (key, window_start) do update set hits = rate_limits.hits + 1
       returning hits, ceil(extract(epoch from window_start) + $2 - extract(epoch from now()))::int as reset_in`,
      [key, windowSeconds],
    );
    // Now and then, clear out windows that ended more than a day ago.
    if (Math.random() < 0.01) {
      await this.db.query(`delete from rate_limits where window_start < now() - interval '2 days'`);
    }
    return { hits: Number(rows[0]!.hits), resetIn: Number(rows[0]!.reset_in) };
  }

  async setChoice(tripId: string, planId: string | null) {
    await this.ensureSchema();
    await this.db.query(
      `update trips set chosen_plan_id = $2::uuid, chosen_at = case when $2::uuid is null then null else now() end where id = $1`,
      [tripId, planId],
    );
  }

  async getChoice(tripId: string): Promise<Choice | null> {
    await this.ensureSchema();
    const { rows } = await this.db.query<{ chosen_plan_id: string | null; chosen_at: Date | string | null }>(
      `select chosen_plan_id, chosen_at from trips where id = $1`,
      [tripId],
    );
    const row = rows[0];
    return row?.chosen_plan_id && row.chosen_at ? { planId: row.chosen_plan_id, chosenAt: iso(row.chosen_at) } : null;
  }

  async setBooked(tripId: string, memberId: string, kind: BookingKind, booked: boolean) {
    await this.ensureSchema();
    if (booked) {
      await this.db.query(
        `insert into bookings (trip_id, trip_member_id, kind, status) values ($1, $2, $3, 'confirmed')
         on conflict (trip_id, trip_member_id, kind) do update set status = 'confirmed'`,
        [tripId, memberId, kind],
      );
    } else {
      await this.db.query(`delete from bookings where trip_id = $1 and trip_member_id = $2 and kind = $3`, [tripId, memberId, kind]);
    }
  }

  async listBooked(tripId: string) {
    await this.ensureSchema();
    const { rows } = await this.db.query<{ trip_member_id: string; kind: BookingKind }>(
      `select trip_member_id, kind from bookings where trip_id = $1 and status = 'confirmed' and kind in ('flight', 'stay')`,
      [tripId],
    );
    return rows.map((r) => ({ memberId: r.trip_member_id, kind: r.kind }));
  }

  async check(): Promise<StoreCheck> {
    try {
      await this.ensureSchema();
    } catch (err) {
      return { ok: false, problem: `couldn't apply automatic migrations (${describeDbError(err)})` };
    }
    try {
      const { rows } = await this.db.query<{ name: string; present: boolean }>(
        `select t.name, to_regclass('public.' || t.name) is not null as present
         from unnest($1::text[]) as t(name)`,
        [REQUIRED_TABLES.map((t) => t.table)],
      );
      const missing = rows.filter((r) => !r.present).map((r) => {
        const t = REQUIRED_TABLES.find((x) => x.table === r.name)!;
        return `${t.table} (migration ${t.migration})`;
      });
      return missing.length ? { ok: false, missing } : { ok: true };
    } catch (err) {
      return { ok: false, problem: describeDbError(err) };
    }
  }

  private async insertMember(tx: Db, tripId: string, member: Member, tokenHash: string) {
    await tx.query(`insert into trip_members (id, trip_id, display_name, role) values ($1, $2, $3, $4)`, [
      member.id,
      tripId,
      member.name,
      member.role,
    ]);
    await tx.query(`insert into member_tokens (trip_member_id, token_hash) values ($1, $2)`, [member.id, tokenHash]);
    if (member.constraints) await this.setConstraintsIn(tx, tripId, member.id, member.constraints);
  }

  private async setConstraintsIn(tx: Db, tripId: string, memberId: string, c: Constraints) {
    await new PostgresStore(tx).setConstraints(tripId, memberId, c);
  }
}

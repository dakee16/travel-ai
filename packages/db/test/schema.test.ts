import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, describe, expect, it } from "vitest";

const migrationsDir = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));

// The bits of Supabase the migration relies on: auth.users, auth.uid() and
// the "authenticated" role that requests run as.
const SUPABASE_STUBS = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create role authenticated;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
`;

const ALEX = "00000000-0000-0000-0000-00000000000a";
const MAYA = "00000000-0000-0000-0000-00000000000b";
const STRANGER = "00000000-0000-0000-0000-00000000000c";

let db: PGlite;

/** Run a query as a signed-in user, the way Supabase does for app requests. */
async function as<T>(userId: string, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(migrationsDir + file, "utf8"));
  }
  await db.exec(`grant usage on schema public to authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;`);

  // Seed as the service role (bypasses RLS), like the API does.
  await db.exec(`
    insert into auth.users values ('${ALEX}'), ('${MAYA}'), ('${STRANGER}');
    insert into public.users (id, display_name) values ('${ALEX}', 'Alex'), ('${MAYA}', 'Maya'), ('${STRANGER}', 'Zed');
    insert into public.trips (id, title, destination, date_options, created_by) values
      ('11111111-1111-1111-1111-111111111111', 'Cancún with the crew',
       '{"name":"Cancún","airport":"CUN","latitude":21.16,"longitude":-86.85}',
       '[{"id":"d2","start":"2027-03-18","end":"2027-03-22"}]', '${ALEX}');
    insert into public.trip_members (id, trip_id, user_id, display_name, role) values
      ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '${ALEX}', 'Alex', 'organizer'),
      ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', '${MAYA}', 'Maya', 'member');
    insert into public.member_constraints values
      ('aaaaaaaa-0000-0000-0000-000000000001', '{d2}', 120000, 'USD', 'JFK', '{beach}', now()),
      ('aaaaaaaa-0000-0000-0000-000000000002', '{d2}', 150000, 'USD', 'JFK', '{own_bed}', now());
  `);
});

describe("Supabase migration", () => {
  it("creates all 18 tables", async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables where table_schema = 'public'`,
    );
    expect(rows[0]!.n).toBe(18);
  });

  it("turns on row-level security for every table", async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it("gives every trip a random join code", async () => {
    const { rows } = await db.query<{ join_code: string }>(`select join_code from public.trips`);
    expect(rows[0]!.join_code).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("privacy rules", () => {
  it("lets members see the trip and each other", async () => {
    const trips = await as(MAYA, `select title from public.trips`);
    expect(trips).toEqual([{ title: "Cancún with the crew" }]);
    const members = await as(MAYA, `select display_name from public.trip_members order by display_name`);
    expect(members).toHaveLength(2);
  });

  it("hides the trip from people who aren't on it", async () => {
    expect(await as(STRANGER, `select * from public.trips`)).toEqual([]);
    expect(await as(STRANGER, `select * from public.trip_members`)).toEqual([]);
  });

  it("shows each person only their own budget, even the organizer", async () => {
    const alexSees = await as<{ budget_minor: string }>(ALEX, `select budget_minor from public.member_constraints`);
    expect(alexSees.map((r) => Number(r.budget_minor))).toEqual([120000]);
    const mayaSees = await as<{ budget_minor: string }>(MAYA, `select budget_minor from public.member_constraints`);
    expect(mayaSees.map((r) => Number(r.budget_minor))).toEqual([150000]);
  });

  it("stops anyone from editing someone else's budget", async () => {
    await as(ALEX, `update public.member_constraints set budget_minor = 1 where trip_member_id = 'aaaaaaaa-0000-0000-0000-000000000002'`);
    const { rows } = await db.query<{ budget_minor: string }>(
      `select budget_minor from public.member_constraints where trip_member_id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
    );
    expect(Number(rows[0]!.budget_minor)).toBe(150000);
  });

  it("lets members add expenses but not strangers", async () => {
    const trip = "11111111-1111-1111-1111-111111111111";
    const payer = "aaaaaaaa-0000-0000-0000-000000000002";
    await as(MAYA, `insert into public.expenses (trip_id, payer_id, description, amount_minor, currency, created_by)
                    values ($1, $2, 'Villa', 186000, 'USD', $3)`, [trip, payer, MAYA]);
    await expect(
      as(STRANGER, `insert into public.expenses (trip_id, payer_id, description, amount_minor, currency, created_by)
                    values ($1, $2, 'Fake', 100, 'USD', $3)`, [trip, payer, STRANGER]),
    ).rejects.toThrow(/row-level security/);
    expect(await as(ALEX, `select description from public.expenses`)).toEqual([{ description: "Villa" }]);
  });

  it("lets only members chat in the trip", async () => {
    const trip = "11111111-1111-1111-1111-111111111111";
    await as(ALEX, `insert into public.messages (trip_id, author_id, body) values ($1, $2, 'Villa?')`, [trip, ALEX]);
    await expect(
      as(STRANGER, `insert into public.messages (trip_id, author_id, body) values ($1, $2, 'hi')`, [trip, STRANGER]),
    ).rejects.toThrow(/row-level security/);
    expect(await as(MAYA, `select body from public.messages`)).toEqual([{ body: "Villa?" }]);
  });
});

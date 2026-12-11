import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

export const migrationsDir = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));

/** The parts of Supabase the migrations rely on: auth.users, auth.uid() and the "authenticated" role. */
export const SUPABASE_STUBS = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create role authenticated;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
`;

export function migrationFiles(): { name: string; sql: string }[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(migrationsDir + name, "utf8") }));
}

/**
 * An in-process Postgres with the migrations applied, for tests.
 * `through: "0002"` stops after that migration, like a database set up before later ones existed.
 */
export async function createTestDb(options: { through?: string } = {}): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  for (const { name, sql } of migrationFiles()) {
    if (options.through && name.slice(0, options.through.length) > options.through) break;
    await db.exec(sql);
  }
  await db.exec(`grant usage on schema public to authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;`);
  return db;
}

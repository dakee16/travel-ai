/**
 * Applies supabase/migrations/*.sql that haven't run yet.
 *   DATABASE_URL=postgres://... pnpm db:migrate
 * Use the Supabase "Session pooler" or direct connection string for this
 * (the transaction pooler can't run multi-statement migrations).
 */
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrationFiles } from "../src/testing.js";
import { connectionConfig } from "../src/connection.js";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No .env: DATABASE_URL must come from the shell.
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL to your Supabase connection string first.");
  process.exit(1);
}

const client = new pg.Client(connectionConfig(url));
await client.connect();
try {
  // The table keeps its pre-rename name so databases set up earlier don't re-run old migrations.
  await client.query(`create table if not exists public.tragent_migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await client.query<{ name: string }>("select name from public.tragent_migrations")).rows.map((r) => r.name));
  let applied = 0;
  for (const { name, sql } of migrationFiles()) {
    if (done.has(name)) continue;
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into public.tragent_migrations (name) values ($1)", [name]);
      await client.query("commit");
      console.log(`Applied ${name}`);
      applied++;
    } catch (err) {
      await client.query("rollback");
      throw new Error(`${name} failed: ${(err as Error).message}`);
    }
  }
  console.log(applied ? `Done: ${applied} migration(s) applied.` : "Database is up to date.");
} finally {
  await client.end();
}

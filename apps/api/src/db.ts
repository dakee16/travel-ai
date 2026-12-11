import pg from "pg";
import { connectionConfig } from "@tragent/db";
import type { Db } from "./pgStore.js";

/** A Db backed by a node-postgres pool (Supabase in production). */
export function poolDb(url: string): Db {
  const pool = new pg.Pool({ ...connectionConfig(url), max: 5, idleTimeoutMillis: 10_000 });
  return {
    query: (text, params) => pool.query(text, params) as never,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn(clientDb(client));
        await client.query("commit");
        return result;
      } catch (err) {
        await client.query("rollback");
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

function clientDb(client: pg.PoolClient): Db {
  return {
    query: (text, params) => client.query(text, params) as never,
    // Already inside a transaction: nested calls join it.
    transaction: (fn) => fn(clientDb(client)),
  };
}

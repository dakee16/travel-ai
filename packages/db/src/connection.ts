import type { ClientConfig } from "pg";

/**
 * Connection settings for a Supabase (or any) Postgres URL.
 * Supabase requires TLS, but its pooler certificate isn't signed by a public CA,
 * so we encrypt without verifying the chain. TODO: pin Supabase's CA certificate.
 * `sslmode` is removed from the URL because pg would let it override this.
 */
export function connectionConfig(url: string): ClientConfig {
  const parsed = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  parsed.searchParams.delete("sslmode");
  return {
    connectionString: parsed.toString(),
    ssl: local ? false : { rejectUnauthorized: false },
  };
}

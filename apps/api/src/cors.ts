/**
 * Which websites may call the API from a browser, from ALLOWED_ORIGINS
 * (comma-separated). Forgiving about the usual slips: a trailing slash or
 * capital letters still match. `*` matches one name part, so
 * `https://travel-web-*.vercel.app` also covers Vercel preview links.
 * Blocked requests are logged with the exact address to add.
 */
export function corsOrigin(setting: string | undefined, log: (message: string) => void = console.warn) {
  const rules = (setting ?? "").split(",").map(normalize).filter(Boolean);
  if (rules.length === 0) return "*";
  const patterns = rules.map((rule) => new RegExp(`^${rule.split("*").map(escapeRegExp).join("[a-z0-9-]*")}$`));
  return (origin: string): string | null => {
    if (!origin) return null; // Not a browser request (curl, server-to-server): no CORS needed.
    if (patterns.some((p) => p.test(normalize(origin)))) return origin;
    log(`CORS: blocked a browser request from ${origin}. Add exactly that to ALLOWED_ORIGINS (now "${setting}") and redeploy.`);
    return null;
  };
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\/+$/, "");
}

function escapeRegExp(value: string) {
  return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

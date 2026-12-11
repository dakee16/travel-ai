/** "$1,200" from minor units. */
export function dollars(minor: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** "12 minutes ago", "just now". */
export function ago(isoTime: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(isoTime).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Local date as YYYY-MM-DD, for date inputs. */
export function isoDay(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(day: string, days: number) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return isoDay(new Date(y, m - 1, d + days));
}

/** "1,860.5" or "$1,860.50" → "1860.50"; null when it isn't an amount. */
export function parseAmount(input: string): string | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Number(cleaned).toFixed(2);
}

/** Cents → "310.00", for sending amounts back to the API. */
export function centsToDecimal(cents: number) {
  return (cents / 100).toFixed(2);
}

/** "Dec 11" from an ISO time. */
export function shortDate(isoTime: string) {
  return new Date(isoTime).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "$12.50", or "$12" when there are no cents. */
export function exactMoney(minor: number, currency = "USD") {
  const whole = minor % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(minor / 100);
}

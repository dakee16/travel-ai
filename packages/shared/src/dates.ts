/**
 * Dates are ISO "YYYY-MM-DD". Flight times are local to their airport,
 * "YYYY-MM-DDTHH:mm" with no offset, which is how airlines show them.
 * Compare local times only when they are in the same time zone
 * (for example, every arrival at the destination airport).
 */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) throw new Error(`Invalid date: ${iso}`);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "2027-03-18" -> "Thu Mar 18" */
export function formatDay(iso: string): string {
  const dt = parseDay(iso);
  return `${WEEKDAYS[dt.getUTCDay()]} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

/** "Thu Mar 18 – Mon Mar 22" */
export function formatDateRange(start: string, end: string): string {
  return `${formatDay(start)} – ${formatDay(end)}`;
}

export function nightsBetween(start: string, end: string): number {
  return Math.round((parseDay(end).getTime() - parseDay(start).getTime()) / 86_400_000);
}

/** Minutes since the epoch for a local time; only for comparing times in one time zone. */
export function localMinutes(local: string): number {
  const [date, time = "00:00"] = local.split("T");
  const [h = 0, min = 0] = time.split(":").map(Number);
  return parseDay(date ?? "").getTime() / 60_000 + h * 60 + min;
}

export function addMinutesLocal(local: string, minutes: number): string {
  return new Date((localMinutes(local) + minutes) * 60_000).toISOString().slice(0, 16);
}

export function hourOf(local: string): number {
  const time = local.split("T")[1] ?? "00:00";
  return Number(time.slice(0, 2));
}

/** "2027-03-18T23:40" -> "11:40pm" */
export function formatClock(local: string): string {
  const time = local.split("T")[1] ?? "00:00";
  const h = Number(time.slice(0, 2));
  const m = time.slice(3, 5);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m}${suffix}`;
}

/** 95 -> "1 hour 35 minutes" */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = `${h} hour${h === 1 ? "" : "s"}`;
  return m === 0 ? hours : `${hours} ${m} minutes`;
}

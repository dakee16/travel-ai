/**
 * Money is always stored in minor units (cents for USD) as an integer,
 * so totals never drift because of floating-point rounding.
 */
export interface Money {
  amount: number;
  currency: string;
}

export function money(amount: number, currency = "USD"): Money {
  if (!Number.isFinite(amount)) throw new Error(`Invalid amount: ${amount}`);
  return { amount: Math.round(amount), currency: currency.toUpperCase() };
}

/** "799.00" -> 79900 minor units. Assumes a currency with 2 decimal places. */
export function fromDecimal(value: string | number, currency = "USD"): Money {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error(`Invalid decimal amount: ${value}`);
  return money(Math.round(n * 100), currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount + b.amount, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount - b.amount, a.currency);
}

export function sum(items: Money[], currency = "USD"): Money {
  return items.reduce((total, m) => add(total, m), money(0, currency));
}

/** Splits a total into `parts` amounts that add back up to exactly the total. */
export function divideEvenly(total: Money, parts: number): Money[] {
  if (!Number.isInteger(parts) || parts <= 0) {
    throw new Error("parts must be a positive whole number");
  }
  const base = Math.trunc(total.amount / parts);
  let remainder = total.amount - base * parts;
  const step = remainder >= 0 ? 1 : -1;
  return Array.from({ length: parts }, () => {
    let amount = base;
    if (remainder !== 0) {
      amount += step;
      remainder -= step;
    }
    return money(amount, total.currency);
  });
}

/** Rounds to the nearest whole unit (dollar), keeping minor units. */
export function roundToWhole(m: Money): Money {
  return money(Math.round(m.amount / 100) * 100, m.currency);
}

/** $1,050 for whole amounts, $12.50 otherwise. */
export function formatMoney(m: Money, locale = "en-US"): string {
  const whole = m.amount % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: m.currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(m.amount / 100);
}

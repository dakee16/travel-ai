import { type Money, divideEvenly, money } from "./money.js";

export interface Share {
  memberId: string;
  amount: Money;
}

export interface ExpenseForSettling {
  id: string;
  payerId: string;
  amount: Money;
  shares: Share[];
}

export interface Transfer {
  from: string;
  to: string;
  amount: Money;
}

export function splitEqually(total: Money, memberIds: string[]): Share[] {
  const parts = divideEvenly(total, memberIds.length);
  return memberIds.map((memberId, i) => ({ memberId, amount: parts[i]! }));
}

/** Positive balance = the member is owed money; negative = the member owes. */
export function computeBalances(
  expenses: ExpenseForSettling[],
  currency: string,
): Map<string, number> {
  const balances = new Map<string, number>();
  const bump = (id: string, delta: number) => balances.set(id, (balances.get(id) ?? 0) + delta);

  for (const e of expenses) {
    if (e.amount.currency !== currency) {
      throw new Error(`Expense ${e.id} is in ${e.amount.currency}; convert it to ${currency} first`);
    }
    const shareTotal = e.shares.reduce((t, s) => t + s.amount.amount, 0);
    if (shareTotal !== e.amount.amount) {
      throw new Error(`Expense ${e.id}: shares add up to ${shareTotal}, not ${e.amount.amount}`);
    }
    bump(e.payerId, e.amount.amount);
    for (const s of e.shares) bump(s.memberId, -s.amount.amount);
  }
  return balances;
}

export interface Payment {
  /** Who paid. */
  from: string;
  /** Who got the money. */
  to: string;
  amount: Money;
}

/**
 * Counts paybacks people have already made: paying moves both people toward
 * even. Returns new balances; the input is left alone.
 */
export function applyPayments(balances: Map<string, number>, payments: Payment[], currency: string): Map<string, number> {
  const next = new Map(balances);
  const bump = (id: string, delta: number) => next.set(id, (next.get(id) ?? 0) + delta);
  for (const p of payments) {
    if (p.amount.currency !== currency) throw new Error(`A payment is in ${p.amount.currency}; convert it to ${currency} first`);
    bump(p.from, p.amount.amount);
    bump(p.to, -p.amount.amount);
  }
  return next;
}

/**
 * Settles everyone up with few payments: the person who owes most pays the
 * person who is owed most, until everyone is square. Ties break by id so the
 * result is the same every time.
 */
export function simplifyDebts(balances: Map<string, number>, currency: string): Transfer[] {
  const order = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const creditors = [...balances].filter(([, v]) => v > 0).map(([id, v]) => [id, v] as [string, number]).sort(order);
  const debtors = [...balances].filter(([, v]) => v < 0).map(([id, v]) => [id, -v] as [string, number]).sort(order);

  const transfers: Transfer[] = [];
  let c = 0;
  let d = 0;
  while (c < creditors.length && d < debtors.length) {
    const creditor = creditors[c]!;
    const debtor = debtors[d]!;
    const amount = Math.min(creditor[1], debtor[1]);
    if (amount > 0) transfers.push({ from: debtor[0], to: creditor[0], amount: money(amount, currency) });
    creditor[1] -= amount;
    debtor[1] -= amount;
    if (creditor[1] === 0) c++;
    if (debtor[1] === 0) d++;
  }
  return transfers;
}

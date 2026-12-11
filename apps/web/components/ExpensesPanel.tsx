"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type BalancesView, type ExpensesView, type PayHandles, type PublicTrip } from "@/lib/api";
import { centsToDecimal, exactMoney, parseAmount, shortDate } from "@/lib/format";

const POLL_MS = 10_000;

const APPS = [
  { key: "venmo", label: "Venmo", placeholder: "@your-venmo" },
  { key: "paypal", label: "PayPal", placeholder: "paypal.me/YourName" },
  { key: "cashapp", label: "Cash App", placeholder: "$YourCashtag" },
] as const;

interface Props {
  trip: PublicTrip;
  token: string;
  meId: string;
}

/** Shared costs: your balance, who pays whom, adding expenses, and the history. */
export function ExpensesPanel({ trip, token, meId }: Props) {
  const [list, setList] = useState<ExpensesView | null>(null);
  const [balances, setBalances] = useState<BalancesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [handles, setHandles] = useState<PayHandles | null>(null);
  const [handlesError, setHandlesError] = useState<string | null>(null);

  useEffect(() => {
    api
      .me(trip.code, token)
      .then((me) => setHandles(me.payHandles ?? {}))
      .catch(() => setHandles({}));
  }, [trip.code, token]);

  const load = useCallback(async () => {
    try {
      const [l, b] = await Promise.all([api.expenses(trip.code, token), api.balances(trip.code, token)]);
      setList(l);
      setBalances(b);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't load expenses.");
    }
  }, [trip.code, token]);

  useEffect(() => {
    void load();
    const id = setInterval(() => document.visibilityState === "visible" && void load(), POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  /** Runs an action, refreshes, and says whether it worked. */
  async function act(key: string, fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await load();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  }

  if (!list || !balances) {
    return (
      <section className="glass card row" style={{ justifyContent: "center", minHeight: 120 }}>
        {error ? <p className="notice error">{error}</p> : <span className="spinner muted" aria-label="Loading expenses" />}
      </section>
    );
  }

  const history = [
    ...list.expenses.map((e) => ({ kind: "expense" as const, at: e.createdAt, e })),
    ...list.payments.map((p) => ({ kind: "payment" as const, at: p.createdAt, p })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const mine = balances.me;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="glass card stack" style={{ gap: 6 }} aria-label="Your balance">
        <span className="eyebrow">Your balance</span>
        {list.expenses.length === 0 ? (
          <h2>No expenses yet</h2>
        ) : mine.even ? (
          <h2 className="done">You're all even</h2>
        ) : mine.owes ? (
          <h2>
            You owe <span className="money">{mine.formatted}</span>
          </h2>
        ) : (
          <h2>
            You're owed <span className="done">{mine.formatted}</span>
          </h2>
        )}
        <p className="small muted">
          Trip total {balances.totalFormatted} across {list.expenses.length} {list.expenses.length === 1 ? "expense" : "expenses"}. Tragent
          never holds money: everyone pays each other directly.
        </p>
      </section>

      {balances.transfers.length > 0 && (
        <section className="glass card stack" style={{ gap: 10 }} aria-label="Settle up">
          <h2>Settle up</h2>
          <p className="small muted">The fewest payments that even everyone out.</p>
          <ul className="facts" style={{ gap: 10 }}>
            {balances.transfers.map((t) => {
              const key = `pay:${t.from}:${t.to}`;
              const links = APPS.filter((app) => t.payLinks?.[app.key]);
              return (
                <li key={key} className="settle-row">
                  <div className="row spread wrap">
                    <span style={{ color: "var(--text)" }}>
                      {t.from === meId ? "You pay" : `${t.fromName} pays`} {t.to === meId ? "you" : t.toName}{" "}
                      <b className="money">{t.formatted}</b>
                    </span>
                    {t.from === meId ? (
                      <button
                        type="button"
                        className="btn primary small"
                        disabled={busy === key}
                        onClick={() => act(key, () => api.addPayment(trip.code, token, t.to, centsToDecimal(t.amount.amount)))}
                      >
                        {busy === key ? <span className="spinner" /> : `I paid ${t.toName}`}
                      </button>
                    ) : (
                      <span className="small faint">{t.to === meId ? `Waiting for ${t.fromName}` : ""}</span>
                    )}
                  </div>
                  {t.from === meId &&
                    (links.length > 0 ? (
                      <div className="row wrap pay-links">
                        <span className="small muted">Pay with</span>
                        {links.map((app) => (
                          <a key={app.key} className="chip" href={t.payLinks![app.key]} target="_blank" rel="noopener noreferrer">
                            {app.label} ↗
                          </a>
                        ))}
                      </div>
                    ) : (
                      <span className="small faint">{t.toName} hasn't added Venmo, PayPal or Cash App yet. Pay them however you usually do.</span>
                    ))}
                </li>
              );
            })}
          </ul>
          {balances.transfers.some((t) => t.from === meId && t.payLinks && Object.keys(t.payLinks).length > 0) && (
            <p className="small faint">Links open the app with the amount filled in. Come back and tap “I paid” once it's sent.</p>
          )}
        </section>
      )}

      {handles && (
        <PayHandlesForm
          handles={handles}
          owed={!mine.even && !mine.owes}
          busy={busy === "handles"}
          error={handlesError}
          onSave={async (next) => {
            setBusy("handles");
            setHandlesError(null);
            try {
              const saved = await api.setPayHandles(trip.code, token, next);
              setHandles(saved.payHandles);
              await load();
              return true;
            } catch (err) {
              setHandlesError(err instanceof ApiError ? err.message : "Couldn't save that. Try again.");
              return false;
            } finally {
              setBusy(null);
            }
          }}
        />
      )}

      <AddExpenseForm trip={trip} meId={meId} busy={busy === "add"} onAdd={(body) => act("add", () => api.addExpense(trip.code, token, body))} />

      {error && <p className="notice error">{error}</p>}

      {history.length > 0 && (
        <section className="glass card stack" style={{ gap: 12 }} aria-label="History">
          <h2>History</h2>
          <ul className="history">
            {history.map((item) =>
              item.kind === "expense" ? (
                <li key={item.e.id}>
                  <div className="row spread" style={{ alignItems: "baseline" }}>
                    <b>{item.e.description}</b>
                    <b className="money">{item.e.formatted}</b>
                  </div>
                  <div className="row spread small muted wrap">
                    <span>
                      {item.e.payer.id === meId ? "You" : item.e.payer.name} paid · split {item.e.shares.length}{" "}
                      {item.e.shares.length === 1 ? "way" : "ways"}
                      {(() => {
                        const share = item.e.shares.find((s) => s.memberId === meId);
                        return share ? ` · your share ${share.formatted}` : "";
                      })()}{" "}
                      · {shortDate(item.e.createdAt)}
                    </span>
                    {item.e.canDelete && (
                      <ConfirmButton
                        id={`del:${item.e.id}`}
                        label="Delete"
                        confirming={confirming}
                        setConfirming={setConfirming}
                        busy={busy === `del:${item.e.id}`}
                        onConfirm={() => act(`del:${item.e.id}`, () => api.deleteExpense(trip.code, token, item.e.id))}
                      />
                    )}
                  </div>
                </li>
              ) : (
                <li key={item.p.id}>
                  <div className="row spread" style={{ alignItems: "baseline" }}>
                    <span className="done">
                      {item.p.from.id === meId ? "You" : item.p.from.name} paid {item.p.to.id === meId ? "you" : item.p.to.name} back
                    </span>
                    <b className="done">{item.p.formatted}</b>
                  </div>
                  <div className="row spread small muted">
                    <span>{shortDate(item.p.createdAt)}</span>
                    {item.p.canDelete && (
                      <ConfirmButton
                        id={`undo:${item.p.id}`}
                        label="Undo"
                        confirming={confirming}
                        setConfirming={setConfirming}
                        busy={busy === `undo:${item.p.id}`}
                        onConfirm={() => act(`undo:${item.p.id}`, () => api.deletePayment(trip.code, token, item.p.id))}
                      />
                    )}
                  </div>
                </li>
              ),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Where people can send you money back. Collapsed once filled in. */
function PayHandlesForm(props: {
  handles: PayHandles;
  owed: boolean;
  busy: boolean;
  error: string | null;
  onSave: (h: PayHandles) => Promise<boolean>;
}) {
  const saved = APPS.filter((app) => props.handles[app.key]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PayHandles>(props.handles);

  useEffect(() => setDraft(props.handles), [props.handles]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await props.onSave(Object.fromEntries(APPS.map((app) => [app.key, (draft[app.key] ?? "").trim()])))) setOpen(false);
  }

  if (!open) {
    return (
      <section className={`glass card stack${props.owed && saved.length === 0 ? " nudge" : ""}`} style={{ gap: 6 }} aria-label="How you get paid back">
        <div className="row spread wrap">
          <h2>How you get paid back</h2>
          <button type="button" className="btn secondary small" onClick={() => setOpen(true)}>
            {saved.length ? "Edit" : "Add"}
          </button>
        </div>
        <p className="small muted">
          {saved.length
            ? saved.map((app) => `${app.label} ${app.key === "cashapp" ? "$" : app.key === "venmo" ? "@" : ""}${props.handles[app.key]}`).join(" · ")
            : props.owed
              ? "You're owed money. Add Venmo, PayPal or Cash App so people can pay you in one tap."
              : "Add Venmo, PayPal or Cash App so people can pay you back in one tap."}
        </p>
      </section>
    );
  }

  return (
    <form className="glass card stack" style={{ gap: 12 }} onSubmit={submit} aria-label="How you get paid back">
      <h2>How you get paid back</h2>
      <p className="small muted">Fill in any you use. The group only sees these on the payment they owe you.</p>
      {APPS.map((app) => (
        <label key={app.key} className="stack" style={{ gap: 4 }}>
          <span className="small">{app.label}</span>
          <input
            className="input"
            value={draft[app.key] ?? ""}
            placeholder={app.placeholder}
            maxLength={100}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setDraft({ ...draft, [app.key]: e.target.value })}
          />
        </label>
      ))}
      {props.error && <p className="notice error">{props.error}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button type="submit" className="btn primary" disabled={props.busy}>
          {props.busy ? <span className="spinner" /> : "Save"}
        </button>
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            setDraft(props.handles);
            setOpen(false);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Asks for a second tap instead of a browser confirm dialog. */
function ConfirmButton(props: {
  id: string;
  label: string;
  confirming: string | null;
  setConfirming: (id: string | null) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  const armed = props.confirming === props.id;
  return (
    <button
      type="button"
      className="link-btn small"
      style={armed ? { color: "var(--coral)" } : undefined}
      disabled={props.busy}
      onClick={() => (armed ? props.onConfirm() : props.setConfirming(props.id))}
      onBlur={() => armed && props.setConfirming(null)}
    >
      {props.busy ? "…" : armed ? `Tap again to ${props.label.toLowerCase()}` : props.label}
    </button>
  );
}

function AddExpenseForm(props: {
  trip: PublicTrip;
  meId: string;
  busy: boolean;
  onAdd: (body: { description: string; amount: string; payerId: string; splitAmong: string[] }) => Promise<boolean>;
}) {
  const { trip, meId } = props;
  const everyone = trip.members.map((m) => m.id);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [payerId, setPayerId] = useState(meId);
  // Track who's left out, so people who join later are in the split by default.
  const [excluded, setExcluded] = useState<string[]>([]);
  const split = everyone.filter((id) => !excluded.includes(id));
  const [problem, setProblem] = useState<string | null>(null);

  const parsed = parseAmount(amount);
  const each = parsed && split.length ? Math.floor((Number(parsed) * 100) / split.length) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (!description.trim()) return setProblem("Say what it was for, like 'Groceries'.");
    if (!parsed || Number(parsed) <= 0) return setProblem("Enter an amount like 240 or 240.50.");
    if (split.length === 0) return setProblem("Pick at least one person to split it with.");
    // Keep what they typed if it didn't save.
    if (!(await props.onAdd({ description: description.trim(), amount: parsed, payerId, splitAmong: split }))) return;
    setDescription("");
    setAmount("");
  }

  return (
    <form className="glass card stack" style={{ gap: 14 }} onSubmit={submit} aria-label="Add an expense">
      <h2>Add an expense</h2>
      <div className="expense-row">
        <label className="field" style={{ flex: 2 }}>
          <span className="field-label">What for?</span>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Groceries" maxLength={120} />
        </label>
        <label className="field" style={{ flex: 1 }}>
          <span className="field-label">Amount ({trip.currency})</span>
          <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="240.00" inputMode="decimal" />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Who paid?</span>
        <select className="input" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
          {trip.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === meId ? `You (${m.name})` : m.name}
            </option>
          ))}
        </select>
      </label>
      <div className="stack" style={{ gap: 8 }}>
        <div className="row spread">
          <span className="field-label">Split between</span>
          <button type="button" className="link-btn small" onClick={() => setExcluded(split.length === everyone.length ? everyone : [])}>
            {split.length === everyone.length ? "Clear" : "Everyone"}
          </button>
        </div>
        <div className="chips">
          {trip.members.map((m) => (
            <button
              type="button"
              key={m.id}
              className="chip"
              aria-pressed={split.includes(m.id)}
              onClick={() => setExcluded((x) => (x.includes(m.id) ? x.filter((id) => id !== m.id) : [...x, m.id]))}
            >
              {m.id === meId ? "You" : m.name}
            </button>
          ))}
        </div>
        {each !== null && (
          <span className="small muted">
            About <span className="money">{exactMoney(each, trip.currency)}</span> each, split evenly between {split.length}.
          </span>
        )}
      </div>
      {problem && <p className="notice error">{problem}</p>}
      <button className="btn primary block" disabled={props.busy}>
        {props.busy ? <span className="spinner" /> : "Add expense"}
      </button>
    </form>
  );
}

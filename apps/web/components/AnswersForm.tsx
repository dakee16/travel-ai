"use client";

import { useState, type FormEvent } from "react";
import type { Constraints, MustHave } from "@iko/shared";
import { api, ApiError, type PublicTrip } from "@/lib/api";
import { HOME_AIRPORTS } from "@/lib/destinations";
import { LockKeyhole } from "lucide-react";
import { usePreferences } from "@/lib/preferences";
import { dollars } from "@/lib/format";

const MUST_HAVES: { value: MustHave; label: string }[] = [
  { value: "beach", label: "Beach" },
  { value: "pool", label: "Pool" },
  { value: "nightlife", label: "Nightlife" },
  { value: "quiet", label: "Quiet nights" },
  { value: "own_bed", label: "Own bed" },
  { value: "nonstop", label: "Nonstop flights" },
];

const MIN_BUDGET = 30000;
const MAX_BUDGET = 500000;

interface Props {
  trip: PublicTrip;
  token: string;
  initial: Constraints | null;
  onSaved: () => void;
  onCancel?: () => void;
}

export function AnswersForm({ trip, token, initial, onSaved, onCancel }: Props) {
  const [dates, setDates] = useState<string[]>(initial?.dateOptionIds ?? []);
  const [budget, setBudget] = useState(initial?.budget.amount ?? 120000);
  const prefs = usePreferences();
  const [typedOrigin, setOrigin] = useState(initial?.origin);
  const origin = typedOrigin ?? prefs.airport;
  const [mustHaves, setMustHaves] = useState<MustHave[]>(initial?.mustHaves ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (dates.length === 0) return setError("Pick at least one date option that works for you.");
    const code = origin.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) return setError("Enter your home airport as a 3-letter code, like JFK.");
    setBusy(true);
    try {
      await api.saveAnswers(trip.code, token, {
        dateOptionIds: dates,
        budget: { amount: budget, currency: trip.currency },
        origin: code,
        mustHaves,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="glass card stack" style={{ gap: 22 }} onSubmit={submit}>
      <div className="stack" style={{ gap: 8 }}>
        <h2>When can you go?</h2>
        <p className="muted small">Pick every option that works.</p>
        {trip.dateOptions.map((d) => (
          <button
            type="button"
            key={d.id}
            className="option"
            aria-pressed={dates.includes(d.id)}
            onClick={() => setDates((ds) => toggle(ds, d.id))}
          >
            <span className="tick">{dates.includes(d.id) ? "✓" : ""}</span>
            {d.label}
          </button>
        ))}
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <h2>Your budget</h2>
        <div className="private-note">
          <LockKeyhole size={16} color="var(--accent)" aria-hidden="true" />
          <span>Only Iko sees this. The group just sees whether a plan fits everyone.</span>
        </div>
        <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
          <span className="budget-value money">
            {dollars(budget, trip.currency)}
            {budget >= MAX_BUDGET ? "+" : ""}
          </span>
          <span className="muted small">per person, all in</span>
        </div>
        <input
          type="range"
          min={MIN_BUDGET}
          max={MAX_BUDGET}
          step={5000}
          value={budget}
          onChange={(e) => setBudget(Number(e.target.value))}
          aria-label="Budget per person, all in"
        />
        <div className="row spread small faint">
          <span>{dollars(MIN_BUDGET, trip.currency)}</span>
          <span>{dollars(MAX_BUDGET, trip.currency)}+</span>
        </div>
        <p className="faint small">All in means flights, stay, food and activities.</p>
      </div>

      <label className="field">
        <span className="field-label">Flying from</span>
        <input
          className="input code"
          list="home-airports"
          value={origin}
          onChange={(e) => setOrigin(e.target.value.toUpperCase().slice(0, 3))}
          placeholder="JFK"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          aria-describedby="airport-hint"
        />
        <datalist id="home-airports">
          {HOME_AIRPORTS.map((a) => (
            <option key={a.code} value={a.code}>
              {a.city}
            </option>
          ))}
        </datalist>
        <span id="airport-hint" className="faint small">
          Your home airport's 3-letter code.
        </span>
      </label>

      <div className="stack" style={{ gap: 8 }}>
        <h2>Must-haves</h2>
        <div className="chips">
          {MUST_HAVES.map((m) => (
            <button
              type="button"
              key={m.value}
              className="chip"
              aria-pressed={mustHaves.includes(m.value)}
              onClick={() => setMustHaves((ms) => toggle(ms, m.value))}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="notice error">{error}</p>}
      <div className="stack" style={{ gap: 8 }}>
        <button className="btn primary block" disabled={busy}>
          {busy ? <span className="spinner" /> : initial ? "Save changes" : "Send to Iko"}
        </button>
        {onCancel ? (
          <button type="button" className="btn secondary block" onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <p className="faint small" style={{ textAlign: "center" }}>
            About 30 seconds. No app needed.
          </p>
        )}
      </div>
    </form>
  );
}

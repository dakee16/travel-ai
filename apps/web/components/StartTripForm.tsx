"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { DESTINATIONS } from "@/lib/destinations";
import { addDays, isoDay } from "@/lib/format";
import { saveSession } from "@/lib/session";

interface Range {
  start: string;
  end: string;
}

const MAX_OPTIONS = 4;

/** The first Thursday on or after the given day. */
function nextThursday(day: string) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const offset = (4 - new Date(y, m - 1, d).getDay() + 7) % 7;
  return addDays(day, offset);
}

export function StartTripForm() {
  const router = useRouter();
  const today = isoDay(new Date());
  const firstStart = nextThursday(addDays(today, 42));
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [destination, setDestination] = useState(DESTINATIONS[0]!.name);
  const [ranges, setRanges] = useState<Range[]>([{ start: firstStart, end: addDays(firstStart, 4) }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (i: number, patch: Partial<Range>) =>
    setRanges((rs) =>
      rs.map((r, j) => {
        if (j !== i) return r;
        const next = { ...r, ...patch };
        // Keep the end after the start when the start moves past it.
        if (patch.start && next.end <= next.start) next.end = addDays(next.start, 4);
        return next;
      }),
    );

  const addOption = () =>
    setRanges((rs) => {
      const last = rs.at(-1)!;
      const start = addDays(last.start, 7);
      return [...rs, { start, end: addDays(start, 4) }];
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (ranges.some((r) => r.start < today)) return setError("Pick dates from today onwards.");
    if (ranges.some((r) => r.end <= r.start)) return setError("Each trip has to end after it starts.");
    const place = DESTINATIONS.find((d) => d.name === destination)!;
    setBusy(true);
    try {
      const { trip, memberId, token } = await api.createTrip({
        title: title.trim() || `${place.name} trip`,
        organizerName: name.trim(),
        destination: place,
        dateOptions: ranges,
      });
      saveSession(trip.code, { memberId, token });
      router.push(`/t/${trip.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't start the trip. Try again.");
      setBusy(false);
    }
  }

  return (
    <form className="glass card stack" onSubmit={submit}>
      <h2>Start a trip</h2>
      <label className="field">
        <span className="field-label">Your name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex" required maxLength={60} autoComplete="given-name" />
      </label>
      <label className="field">
        <span className="field-label">Where to?</span>
        <select className="input" value={destination} onChange={(e) => setDestination(e.target.value)}>
          {DESTINATIONS.map((d) => (
            <option key={d.name} value={d.name}>
              {d.name} ({d.airport})
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Trip name</span>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={`${destination} with the crew`}
          maxLength={120}
        />
      </label>
      <div className="field stack" style={{ gap: 8 }}>
        <span className="field-label">Date options</span>
        <span className="muted small">Add a few. Everyone picks the ones that work, and Tragent plans the one most people can make.</span>
        {ranges.map((r, i) => (
          <div className="date-pair" key={i}>
            <input
              className="input"
              type="date"
              aria-label={`Option ${i + 1} start`}
              min={today}
              value={r.start}
              onChange={(e) => update(i, { start: e.target.value })}
              required
            />
            <span className="faint">to</span>
            <input
              className="input"
              type="date"
              aria-label={`Option ${i + 1} end`}
              min={addDays(r.start, 1)}
              value={r.end}
              onChange={(e) => update(i, { end: e.target.value })}
              required
            />
            {ranges.length > 1 ? (
              <button type="button" className="link-btn" onClick={() => setRanges((rs) => rs.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
                Remove
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
        {ranges.length < MAX_OPTIONS && (
          <button type="button" className="btn secondary small" style={{ alignSelf: "flex-start" }} onClick={addOption}>
            Add another option
          </button>
        )}
      </div>
      {error && <p className="notice error">{error}</p>}
      <button className="btn primary block" disabled={busy || !name.trim()}>
        {busy ? <span className="spinner" /> : "Create the trip link"}
      </button>
      <p className="faint small">You'll get a link to drop in the group chat. No app or sign-up needed.</p>
    </form>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, ChevronDown, MapPin, Plus, UserRound, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api";
import { DESTINATIONS } from "@/lib/destinations";
import { addDays, isoDay } from "@/lib/format";
import { saveSession } from "@/lib/session";
import { usePreferences } from "@/lib/preferences";
import { Modal } from "./Modal";

interface Range {
  start: string;
  end: string;
}
const blank = { start: "", end: "" };
const short = (date: string) =>
  new Date(date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function StartTripForm({ place, setPlace }: { place: string; setPlace: (place: string) => void }) {
  const router = useRouter();
  const prefs = usePreferences();
  const [title, setTitle] = useState("");
  const [typedName, setName] = useState<string>();
  const name = typedName ?? prefs.name;
  const [destination, setDestination] = useState("");
  const [ranges, setRanges] = useState<Range[]>([blank]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const today = isoDay(new Date());
  useEffect(() => {
    if (place) {
      setDestination(place);
      setOpen(true);
      setPlace("");
    }
  }, [place, setPlace]);

  function update(i: number, patch: Partial<Range>) {
    setRanges((rs) =>
      rs.map((r, j) => {
        if (i !== j) return r;
        const next = { ...r, ...patch };
        if (patch.start && next.end && next.end <= patch.start) next.end = addDays(patch.start, 4);
        return next;
      }),
    );
  }
  const first = ranges[0]!;
  const label =
    first.start && first.end
      ? short(first.start) + " – " + short(first.end) + (ranges.length > 1 ? " +" + (ranges.length - 1) : "")
      : "Add dates";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    const chosen = DESTINATIONS.find((d) => d.name === destination);
    if (!chosen) return setError("Choose a destination.");
    if (!name.trim()) return setError("Add your name.");
    if (ranges.some((r) => !r.start || !r.end || r.start < today || r.end <= r.start))
      return setError("Choose a start date from today onwards and a later end date.");
    if (new Set(ranges.map((r) => r.start + r.end)).size !== ranges.length)
      return setError("Choose different dates for each option.");
    setBusy(true);
    try {
      const { trip, memberId, token } = await api.createTrip({
        title: title.trim() || chosen.name + " trip",
        organizerName: name.trim(),
        destination: chosen,
        dateOptions: ranges,
      });
      saveSession(trip.code, { memberId, token });
      router.push("/t/" + trip.code);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? err.message : "Couldn’t start the trip. Try again.");
    }
  }

  function destinationSelect() {
    return (
      <select
        aria-label="Destination"
        className="input"
        value={destination}
        onChange={(e) => setDestination(e.target.value)}
        required
      >
        <option disabled value="">
          Where to?
        </option>
        {DESTINATIONS.map((d) => (
          <option key={d.name} value={d.name}>
            {d.name} ({d.airport})
          </option>
        ))}
      </select>
    );
  }

  return (
    <>
      <div className="planner">
        <div className="segment">
          <MapPin />
          <span>
            Destination<strong>{destination || "Where to?"}</strong>
          </span>
          <ChevronDown size={16} />
          {destinationSelect()}
        </div>
        <button className="segment" onClick={() => setOpen(true)}>
          <CalendarDays />
          <span>
            Travel dates<strong>{label}</strong>
          </span>
          <ChevronDown size={16} />
        </button>
        <label className="segment">
          <UserRound />
          <span>
            Your name
            <input
              aria-label="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your name"
              maxLength={60}
              autoComplete="given-name"
              onKeyDown={(e) => {
                if (e.key === "Enter") setOpen(true);
              }}
            />
          </span>
        </label>
        <button className="btn primary start" onClick={() => setOpen(true)}>
          Start a trip <ArrowRight size={20} />
        </button>
      </div>
      {open && (
        <Modal
          title="Start a trip"
          onClose={() => {
            if (!busy) {
              setOpen(false);
              setError("");
            }
          }}
        >
          <form onSubmit={submit} className="stack modal-body">
            <label className="field">
              <span className="field-label">Destination</span>
              {destinationSelect()}
            </label>
            <div className="pair">
              <label className="field">
                <span className="field-label">Your name</span>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="First name"
                  required
                  maxLength={60}
                  autoComplete="given-name"
                />
              </label>
              <label className="field">
                <span className="field-label">
                  Trip name <span className="faint">(optional)</span>
                </span>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={(destination || "Group") + " trip"}
                  maxLength={120}
                />
              </label>
            </div>
            <div className="stack dates">
              <span className="field-label">Travel dates</span>
              <p className="muted small">Suggest up to four options. Everyone picks the dates that work.</p>
              {ranges.map((range, i) => (
                <div key={i} className="date-pair">
                  <label className="flight-date">
                    Depart{" "}
                    <input
                      type="date"
                      className="input"
                      aria-label={"Option " + (i + 1) + " start"}
                      min={today}
                      required
                      value={range.start}
                      onChange={(e) => update(i, { start: e.target.value })}
                    />
                  </label>
                  <ArrowRight size={14} />
                  <label className="flight-date">
                    Return{" "}
                    <input
                      type="date"
                      className="input"
                      aria-label={"Option " + (i + 1) + " end"}
                      min={addDays(range.start || today, 1)}
                      required
                      value={range.end}
                      onChange={(e) => update(i, { end: e.target.value })}
                    />
                  </label>
                  {ranges.length > 1 && (
                    <button
                      type="button"
                      className="round"
                      onClick={() => setRanges((rs) => rs.filter((_, j) => i !== j))}
                      aria-label={"Remove option " + (i + 1)}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}
              {ranges.length < 4 && (
                <button type="button" className="quiet" onClick={() => setRanges([...ranges, blank])}>
                  <Plus size={16} />
                  Add another option
                </button>
              )}
            </div>
            {error && (
              <p role="alert" className="notice error">
                {error}
              </p>
            )}
            <button className="btn primary block" disabled={busy}>
              {busy ? (
                <span className="spinner" />
              ) : (
                <>
                  Create trip link <ArrowRight size={17} />
                </>
              )}
            </button>
            <p className="muted small">Share the link with your group. No app or sign-up needed.</p>
          </form>
        </Modal>
      )}
    </>
  );
}

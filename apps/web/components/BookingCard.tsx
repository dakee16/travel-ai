"use client";

import { useState } from "react";
import type { BookingView } from "@/lib/api";

interface Props {
  booking: Extract<BookingView, { chosen: object }>;
  /** Destination airport code, e.g. LAS. */
  destination: string;
  joined: boolean;
  isOrganizer: boolean;
  onBooked: (kind: "flight" | "stay", booked: boolean) => Promise<void>;
  onUnlock: () => Promise<void>;
}

/** Once a plan is locked in: who books what, with links filled in, and who's done. */
export function BookingCard({ booking, destination, joined, isOrganizer, onBooked, onUnlock }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const { chosen, mine, stay, stayBooker, group } = booking;
  const going = group.filter((g) => g.going);
  const flightsDone = going.filter((g) => g.flightBooked).length;

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="glass card stack booking-card" style={{ gap: 18 }} aria-label="Booking">
      <div className="stack" style={{ gap: 6 }}>
        <span className="eyebrow done">Going with Plan {chosen.letter}</span>
        <h2 style={{ fontSize: 24 }}>{chosen.stayName}</h2>
        <p className="muted">
          {chosen.dates}, {stay.guests} {stay.guests === 1 ? "person" : "people"}
        </p>
      </div>

      {mine && (
        <div className="stack booking-part" style={{ gap: 10 }}>
          <h3>Your flight</h3>
          {mine.flight ? (
            <>
              <p className="small muted">
                <b style={{ color: "var(--ink)" }}>
                  {mine.flight.origin} ⇄ {destination}, round trip
                </b>
                . Outbound leaves {mine.flight.depart}, lands {mine.flight.arrive}
                {mine.flight.nonstop ? ", nonstop" : ""}, about <span className="money">{mine.flight.price}</span>
              </p>
              <div className="row wrap">
                <a className="btn secondary small booking" href={mine.flight.url} target="_blank" rel="noopener noreferrer">
                  Find this flight ↗
                </a>
                <BookedToggle
                  booked={mine.flightBooked}
                  label="I've booked my flight"
                  doneLabel="Flight booked"
                  busy={busy === "flight"}
                  onChange={(b) => run("flight", () => onBooked("flight", b))}
                />
              </div>
            </>
          ) : (
            <p className="small muted">
              This plan has no flight for you. It was made before you added your details, or you can't make these dates. Ask the
              organizer to get new plans.
            </p>
          )}
        </div>
      )}

      <div className="stack booking-part" style={{ gap: 10 }}>
        <h3>The stay</h3>
        {mine?.isStayBooker ? (
          <>
            <p className="small muted">
              You book the stay for all {stay.guests} ({stay.rooms} {stay.rooms === 1 ? "room" : "rooms"}). Everyone pays you back
              through expenses.
            </p>
            <div className="row wrap">
              {stay.links.direct && (
                <a className="btn secondary small booking" href={stay.links.direct} target="_blank" rel="noopener noreferrer">
                  Book this stay ↗
                </a>
              )}
              <a className="btn secondary small booking" href={stay.links.booking} target="_blank" rel="noopener noreferrer">
                Hotels on Booking.com ↗
              </a>
              <a className="btn secondary small booking" href={stay.links.airbnb} target="_blank" rel="noopener noreferrer">
                Homes on Airbnb ↗
              </a>
            </div>
            <BookedToggle
              booked={mine.stayBooked}
              label="I've booked the stay"
              doneLabel="Stay booked"
              busy={busy === "stay"}
              onChange={(b) => run("stay", () => onBooked("stay", b))}
            />
          </>
        ) : (
          <p className="small muted">
            {stayBooker?.name ?? "The organizer"} books the stay for everyone.{" "}
            {group.find((g) => g.memberId === stayBooker?.memberId)?.stayBooked ? (
              <span className="done">✓ Booked.</span>
            ) : (
              "Not booked yet."
            )}
          </p>
        )}
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <div className="row spread">
          <h3>Flights booked</h3>
          <span className="small muted">
            <b className={flightsDone === going.length && going.length > 0 ? "done" : undefined}>{flightsDone}</b> of {going.length}
          </span>
        </div>
        <ul className="facts">
          {group.map((g) => (
            <li key={g.memberId} className="row spread">
              <span style={{ color: "var(--ink)" }}>
                {g.name}
                {g.role === "organizer" ? " (organizer)" : ""}
              </span>
              <span className={g.flightBooked ? "done" : "faint"}>
                {!g.going ? "not on this plan" : g.flightBooked ? "✓ flight booked" : "not yet"}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {!joined && <p className="notice">Join the trip above to see your own flight and tick it off.</p>}

      {isOrganizer && (
        <button
          type="button"
          className="link-btn small"
          style={{ alignSelf: "flex-start" }}
          disabled={busy === "unlock"}
          onClick={() => run("unlock", onUnlock)}
        >
          Pick a different plan
        </button>
      )}
    </section>
  );
}

function BookedToggle(props: { booked: boolean; label: string; doneLabel: string; busy: boolean; onChange: (booked: boolean) => void }) {
  return props.booked ? (
    <span className="row" style={{ gap: 8 }}>
      <span className="badge" style={{ background: "var(--ao)", color: "var(--on-accent)" }}>
        ✓ {props.doneLabel}
      </span>
      <button type="button" className="link-btn small" disabled={props.busy} onClick={() => props.onChange(false)}>
        Undo
      </button>
    </span>
  ) : (
    <button type="button" className="btn primary small" disabled={props.busy} onClick={() => props.onChange(true)}>
      {props.busy ? <span className="spinner" /> : props.label}
    </button>
  );
}

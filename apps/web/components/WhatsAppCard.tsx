"use client";

import { useState } from "react";
import { api, ApiError, type PublicTrip } from "@/lib/api";

/** Connects this person's WhatsApp to the trip: Tragent then sends plans, votes and reminders there. */
export function WhatsAppCard({ trip, token, connected }: { trip: PublicTrip; token: string; connected: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api.whatsappLink(trip.code, token);
      // wa.me opens the WhatsApp app on phones, and WhatsApp Web on computers.
      window.location.href = url;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't open WhatsApp. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (connected) {
    return (
      <section className="glass card row wa-card" style={{ gap: 10 }} aria-label="WhatsApp">
        <span className="wa-dot" aria-hidden="true" />
        <p className="small muted" style={{ margin: 0 }}>
          <b style={{ color: "var(--text)" }}>Connected on WhatsApp.</b> Tragent sends plans, votes and reminders there. Reply STOP in
          the chat to turn them off.
        </p>
      </section>
    );
  }

  return (
    <section className="glass card stack wa-card" style={{ gap: 10 }} aria-label="WhatsApp">
      <div className="row" style={{ gap: 10 }}>
        <span className="wa-dot" aria-hidden="true" />
        <h2>Get updates on WhatsApp</h2>
      </div>
      <p className="small muted">
        Answer, see plans and vote right in WhatsApp. Tragent messages you when there's news, like when plans are ready. Nothing goes
        to your group chats.
      </p>
      {error && <p className="notice error">{error}</p>}
      <button type="button" className="btn secondary block" onClick={open} disabled={busy}>
        {busy ? <span className="spinner" /> : "Continue on WhatsApp"}
      </button>
    </section>
  );
}

/** "Join on WhatsApp": opens a chat with Tragent with the trip code filled in. */
export function joinOnWhatsAppUrl(number: string, trip: PublicTrip) {
  return `https://wa.me/${number}?text=${encodeURIComponent(`Hi Tragent! I'd like to join "${trip.title}" (trip: ${trip.code})`)}`;
}

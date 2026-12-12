"use client";

import { Copy, Check, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { PublicTrip } from "@/lib/api";

export function ShareCard({ trip }: { trip: PublicTrip }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => setUrl(`${window.location.origin}/t/${trip.code}`), [trip.code]);

  const message = `Help plan ${trip.title}: add your dates and budget (it stays private) here ${url}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", url);
    }
  }

  return (
    <section className="glass card stack" style={{ gap: 12 }}>
      <div className="stack" style={{ gap: 4 }}>
        <h2>Invite the group</h2>
        <p className="muted small">
          Drop this link in your group chat. Everyone adds their details in about 30 seconds.
        </p>
      </div>
      <div className="row glass thick" style={{ padding: "6px 6px 6px 14px", borderRadius: 15 }}>
        <span className="share-url">{url || "…"}</span>
        <button className="btn primary small" onClick={copy} type="button">
          {copied ? (
            <>
              <Check size={15} /> Copied
            </>
          ) : (
            <>
              <Copy size={15} /> Copy link
            </>
          )}
        </button>
      </div>
      <a
        className="btn secondary small"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={16} /> Share on WhatsApp
      </a>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Me, type PlansResult, type PublicTrip } from "@/lib/api";
import { ago, dollars } from "@/lib/format";
import { clearSession, loadSession, saveSession, type Session } from "@/lib/session";
import { AnswersForm } from "./AnswersForm";
import { Members } from "./Members";
import { PlanCard } from "./PlanCard";
import { ShareCard } from "./ShareCard";

const POLL_MS = 10_000;
const MUST_HAVE_TEXT: Record<string, string> = {
  beach: "beach",
  pool: "pool",
  nightlife: "nightlife",
  quiet: "quiet nights",
  own_bed: "own bed",
  nonstop: "nonstop flights",
};

export function TripPage({ code }: { code: string }) {
  const [trip, setTrip] = useState<PublicTrip | null>(null);
  const [missing, setMissing] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [plans, setPlans] = useState<PlansResult | null>(null);
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async (s: Session | null = session) => {
      try {
        setTrip(await api.getTrip(code));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        return;
      }
      if (s) {
        try {
          setMe(await api.me(code, s.token));
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            clearSession(code);
            setSession(null);
            setMe(null);
          }
        }
      }
      try {
        setPlans(await api.getPlans(code, s?.token));
      } catch {
        // Keep showing the last plans; the next refresh tries again.
      }
    },
    [code, session],
  );

  // First load: pick up this browser's place in the trip, if any.
  useEffect(() => {
    const s = loadSession(code);
    setSession(s);
    void refresh(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Keep the page current while people answer and vote.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && !planning) void refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [refresh, planning]);

  async function join(name: string) {
    const joined = await api.join(code, name);
    const s = { memberId: joined.memberId, token: joined.token };
    saveSession(code, s);
    setSession(s);
    setEditing(true);
    await refresh(s);
  }

  async function makePlans() {
    if (!session) return;
    setError(null);
    setPlanning(true);
    try {
      setPlans(await api.makePlans(code, session.token));
      document.getElementById("plans")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't get plans. Try again.");
    } finally {
      setPlanning(false);
    }
  }

  async function vote(planId: string) {
    if (!session || !plans) return;
    setVoting(true);
    try {
      const votes = await api.vote(code, session.token, planId);
      setPlans({ ...plans, votes });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save your vote.");
      void refresh();
    } finally {
      setVoting(false);
    }
  }

  if (missing) {
    return (
      <Shell>
        <section className="glass card stack">
          <h1>This trip link doesn't work</h1>
          <p className="muted">It may have a typo, or the trip was removed. Ask whoever sent it for a fresh link.</p>
          <Link className="btn primary" href="/">
            Start your own trip
          </Link>
        </section>
      </Shell>
    );
  }

  if (!trip) {
    return (
      <Shell>
        <section className="glass card row" style={{ justifyContent: "center", minHeight: 160 }}>
          <span className="spinner muted" aria-label="Loading the trip" />
        </section>
      </Shell>
    );
  }

  const organizer = trip.members.find((m) => m.role === "organizer");
  const isOrganizer = me?.role === "organizer";
  const answered = trip.members.filter((m) => m.hasAnswered).length;
  const showForm = me && (editing || !me.constraints);
  const tally = plans?.votes.tally ?? {};
  const topVotes = Math.max(0, ...Object.values(tally));


  const youSection = (
    <>
      {!session && <JoinCard onJoin={join} />}

        {session && !me && (
          <section className="glass card row" style={{ justifyContent: "center", minHeight: 100 }}>
            <span className="spinner muted" aria-label="Loading your details" />
          </section>
        )}

        {showForm && session && (
          <AnswersForm
            trip={trip}
            token={session.token}
            initial={me.constraints}
            onCancel={me.constraints ? () => setEditing(false) : undefined}
            onSaved={() => {
              setEditing(false);
              void refresh();
            }}
          />
        )}

        {me?.constraints && !editing && (
          <section className="glass card stack" style={{ gap: 10 }}>
            <div className="row spread">
              <h2 className="done">✓ You're in, {me.name}</h2>
              <button className="btn secondary small" onClick={() => setEditing(true)}>
                Edit
              </button>
            </div>
            <ul className="facts">
              <li>
                Dates:{" "}
                {trip.dateOptions
                  .filter((d) => me.constraints!.dateOptionIds.includes(d.id))
                  .map((d) => d.label)
                  .join(", ")}
              </li>
              <li>
                Budget: <span className="money">{dollars(me.constraints.budget.amount, me.constraints.budget.currency)}</span> per
                person, all in (only you and Tragent see this)
              </li>
              <li>Flying from {me.constraints.origin}</li>
              {me.constraints.mustHaves.length > 0 && <li>Must-haves: {me.constraints.mustHaves.map((m) => MUST_HAVE_TEXT[m] ?? m).join(", ")}</li>}
            </ul>
          </section>
        )}
    </>
  );
  const shareSection = me && <ShareCard trip={trip} />;
  const organizerSection = isOrganizer && (
          <section className="glass card stack" style={{ gap: 12 }}>
            <h2>{plans ? "Need different options?" : "Ready for plans?"}</h2>
            <p className="muted small">
              {answered === trip.members.length
                ? "Everyone has answered."
                : `${answered} of ${trip.members.length} have answered. Plans cover the people who've answered so far, so waiting for the rest gives better results.`}
              {plans ? " Getting new plans starts a fresh vote." : ""}
            </p>
            <button className="btn primary block" onClick={makePlans} disabled={planning || answered === 0}>
              {planning ? (
                <>
                  <span className="spinner" /> Finding flights and stays…
                </>
              ) : plans ? (
                "Get new plans"
              ) : (
                "Get 3 plans"
              )}
            </button>
          </section>
        );
  const errorNotice = error && <p className="notice error">{error}</p>;
  const waitingNotice = !plans && me?.constraints && !isOrganizer && (
          <p className="notice">
            Thanks! {organizer?.name ?? "The organizer"} gets the plans once more people have answered. This page updates by itself.
          </p>
        );
  const plansSection = plans && (
          <section id="plans" className="stack" style={{ gap: 14, scrollMarginTop: 16 }}>
            <div className="stack" style={{ gap: 6, padding: "8px 2px 0" }}>
              <h2 style={{ fontSize: 24 }}>Your {plans.plans.length} plans</h2>
              <p className="muted">
                Every plan uses <b style={{ color: "var(--text)" }}>{plans.dates}</b>, the dates that work for the most people.
              </p>
              <p className="small muted">
                {plans.votes.total} of {trip.members.length} have voted
              </p>
            </div>
            {plans.provider === "sample" && (
              <p className="notice warn">Sample prices for now. Live flight and stay prices switch on once the fare search is connected.</p>
            )}
            {plans.cannotMake.length > 0 && (
              <p className="notice warn">{plans.cannotMake.join(", ")} can't make these dates.</p>
            )}
            {plans.plans.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                votes={tally[p.id] ?? 0}
                leading={(tally[p.id] ?? 0) === topVotes && topVotes > 0}
                mine={plans.votes.mine === p.id}
                canVote={Boolean(me)}
                busy={voting}
                onVote={() => vote(p.id)}
              />
            ))}
            {!me && <p className="notice">Join the trip above to vote.</p>}
            {plans.plans[0] && (
              <p className="faint small" style={{ textAlign: "center" }}>
                Prices checked {ago(plans.plans[0].pricesCheckedAt)}. Tragent re-checks them before anyone books.
              </p>
            )}
          </section>
        );

  return (
    <Shell>
      <div className="stack" style={{ gap: 16 }}>
        <section className="glass card stack" style={{ gap: 14 }}>
          <span className="eyebrow">{isOrganizer ? "Your trip" : `${organizer?.name ?? "A friend"} invited you to plan`}</span>
          <h1>{trip.title}</h1>
          <p className="muted">
            {trip.destination.name} · {trip.members.length} {trip.members.length === 1 ? "person" : "people"} · organized by{" "}
            {isOrganizer ? "you" : organizer?.name}
          </p>
          <Members trip={trip} />
        </section>

        {plans ? (
          <>
            {plansSection}
            {errorNotice}
            {youSection}
            {organizerSection}
            {shareSection}
          </>
        ) : (
          <>
            {youSection}
            {shareSection}
            {organizerSection}
            {errorNotice}
            {waitingNotice}
          </>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="page">
      <header className="topbar">
        <Link href="/" className="logo">
          <span className="logo-dot" /> tragent
        </Link>
      </header>
      {children}
    </main>
  );
}

function JoinCard({ onJoin }: { onJoin: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onJoin(name.trim());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't join. Try again.");
      setBusy(false);
    }
  }

  return (
    <form className="glass card stack" onSubmit={submit}>
      <h2>Join the trip</h2>
      <label className="field">
        <span className="field-label">What should the group call you?</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" required maxLength={60} autoComplete="given-name" />
      </label>
      {error && <p className="notice error">{error}</p>}
      <button className="btn primary block" disabled={busy || !name.trim()}>
        {busy ? <span className="spinner" /> : "Join"}
      </button>
    </form>
  );
}

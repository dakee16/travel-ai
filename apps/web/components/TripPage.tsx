"use client";

import Link from "next/link";
import { CalendarDays, MapPin, ReceiptText, UsersRound } from "lucide-react";
import { cover } from "@/lib/destinations";
import { usePreferences } from "@/lib/preferences";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  api,
  ApiError,
  type BookingView,
  type Me,
  type PlansResult,
  type PublicTrip,
  type WhatsAppInfo,
} from "@/lib/api";
import { ago, dollars } from "@/lib/format";
import { clearSession, loadSession, saveSession, type Session } from "@/lib/session";
import { priceNote } from "@/lib/sources";
import { AnswersForm } from "./AnswersForm";
import { BookingCard } from "./BookingCard";
import { ExpensesPanel } from "./ExpensesPanel";
import { Members } from "./Members";
import { PlanCard } from "./PlanCard";
import { ShareCard } from "./ShareCard";
import { WhatsAppCard, joinOnWhatsAppUrl } from "./WhatsAppCard";
import { MeetingMap } from "./MeetingMap";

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
  const [loadError, setLoadError] = useState(false);
  const [missing, setMissing] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [plans, setPlans] = useState<PlansResult | null>(null);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"trip" | "expenses">("trip");
  const [whatsapp, setWhatsapp] = useState<WhatsAppInfo | null>(null);

  useEffect(() => {
    api.whatsapp().then(setWhatsapp, () => setWhatsapp(null));
  }, []);

  // #expenses in the address opens the Expenses tab (and survives a reload).
  useEffect(() => {
    const follow = () => setTab(window.location.hash === "#expenses" ? "expenses" : "trip");
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const switchTab = (next: "trip" | "expenses") => {
    setTab(next);
    window.history.replaceState(null, "", next === "expenses" ? "#expenses" : window.location.pathname);
  };

  const refresh = useCallback(
    async (s: Session | null = session) => {
      try {
        setTrip(await api.getTrip(code));
        setLoadError(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setLoadError(true);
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
        const latest = await api.getPlans(code, s?.token);
        setPlans(latest);
        setBooking(latest?.choice ? await api.booking(code, s?.token) : null);
      } catch {
        // Keep showing the last plans; the next refresh tries again.
      }
    },
    [code, session],
  );

  // First load: pick up this browser's place in the trip, if any. A one-time
  // link from the WhatsApp chat (?s=…) signs that person in on this browser.
  useEffect(() => {
    void (async () => {
      let s = loadSession(code);
      const url = new URL(window.location.href);
      const signin = url.searchParams.get("s");
      if (signin) {
        url.searchParams.delete("s");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
        try {
          const signed = await api.signIn(code, signin);
          s = { memberId: signed.memberId, token: signed.token };
          saveSession(code, s);
        } catch (err) {
          setError(err instanceof ApiError ? err.message : "That sign-in link didn't work.");
        }
      }
      setSession(s);
      await refresh(s);
    })();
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
      document.getElementById("plans")?.scrollIntoView({ block: "start" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't get plans. Try again.");
    } finally {
      setPlanning(false);
    }
  }

  async function choose(planId: string | null) {
    if (!session || !plans) return;
    setError(null);
    try {
      const view = await api.choose(code, session.token, planId);
      setBooking(view.chosen ? view : null);
      setPlans({
        ...plans,
        choice: view.chosen ? { planId: view.chosen.planId, chosenAt: view.chosen.chosenAt } : null,
      });
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't lock in that plan.");
    }
  }

  async function markBooked(kind: "flight" | "stay", booked: boolean) {
    if (!session) return;
    setError(null);
    try {
      setBooking(await api.setBooked(code, session.token, kind, booked));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save that.");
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

  if (!trip && loadError) {
    return (
      <Shell>
        <section className="glass card stack">
          <h1>Couldn’t load this trip</h1>
          <p className="muted">Check your connection and try again.</p>
          <button className="btn primary" onClick={() => void refresh()}>
            Try again
          </button>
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
      {!session && (
        <JoinCard onJoin={join} whatsappUrl={whatsapp?.number ? joinOnWhatsAppUrl(whatsapp.number, trip) : undefined} />
      )}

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
              Budget:{" "}
              <span className="money">{dollars(me.constraints.budget.amount, me.constraints.budget.currency)}</span> per
              person, all in (only you and Iko see this)
            </li>
            <li>Flying from {me.constraints.origin}</li>
            {me.constraints.mustHaves.length > 0 && (
              <li>Must-haves: {me.constraints.mustHaves.map((m) => MUST_HAVE_TEXT[m] ?? m).join(", ")}</li>
            )}
          </ul>
        </section>
      )}
    </>
  );
  const whatsappSection = me && session && whatsapp?.available && (
    <WhatsAppCard trip={trip} token={session.token} connected={Boolean(me.whatsapp?.connected)} />
  );
  const shareSection = me && (
    <>
      {whatsappSection}
      <ShareCard trip={trip} />
    </>
  );
  const organizerSection = isOrganizer && (
    <section className="glass card stack" style={{ gap: 12 }}>
      <h2>{plans ? "Need different options?" : "Ready for plans?"}</h2>
      <p className="muted small">
        {answered === trip.members.length
          ? "Everyone has answered."
          : `${answered} of ${trip.members.length} have answered. Plans cover the people who've answered so far, so waiting for the rest gives better results.`}
        {plans
          ? ` Getting new plans starts a fresh vote${plans.choice ? " and unlocks the plan you picked" : ""}.`
          : ""}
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
      Thanks! {organizer?.name ?? "The organizer"} gets the plans once more people have answered. This page updates by
      itself.
    </p>
  );
  const plansSection = plans && (
    <section id="plans" className="stack" style={{ gap: 14, scrollMarginTop: 16 }}>
      <div className="stack plans-head" style={{ gap: 6, padding: "8px 2px 0" }}>
        <h2>{plans.choice ? "All the plans" : `Your ${plans.plans.length} plans`}</h2>
        <p className="muted">
          Every plan uses <b style={{ color: "var(--ink)" }}>{plans.dates}</b>, the dates that work for the most
          people.
        </p>
        <p className="small muted">
          {plans.votes.total} of {trip.members.length} have voted
        </p>
      </div>
      {priceNote(plans.sources, plans.provider) && (
        <p className="notice warn">{priceNote(plans.sources, plans.provider)}</p>
      )}
      {plans.cannotMake.length > 0 && (
        <p className="notice warn">{plans.cannotMake.join(", ")} can't make these dates.</p>
      )}
      <div className="plan-grid">
        {plans.plans.map((p) => (
          <PlanCard
            key={p.id}
            plan={p}
            votes={tally[p.id] ?? 0}
            leading={(tally[p.id] ?? 0) === topVotes && topVotes > 0}
            mine={plans.votes.mine === p.id}
            canVote={Boolean(me) && !plans.choice}
            busy={voting}
            onVote={() => vote(p.id)}
            chosen={plans.choice?.planId === p.id}
            canChoose={isOrganizer && !plans.choice}
            onChoose={() => choose(p.id)}
          />
        ))}
      </div>
      {!me && !plans.choice && <p className="notice">Join the trip above to vote.</p>}
      {plans.plans[0] && (
        <p className="faint small" style={{ textAlign: "center" }}>
          Prices checked {ago(plans.plans[0].pricesCheckedAt)}. Iko re-checks them before anyone books.
        </p>
      )}
    </section>
  );

  const image = cover(trip.destination.name);
  return (
    <Shell>
      <section className="trip-banner">
        <div className="trip-banner-copy">
          {image && <div className="postcard-photo" style={{ backgroundImage: "url(" + image + ")" }} />}
          <span className="eyebrow">
            {isOrganizer ? "Your trip" : (organizer?.name ?? "A friend") + " invited you to plan"}
          </span>
          <h1>{trip.title}</h1>
          <div className="row wrap">
            <MapPin size={17} />
            {trip.destination.name} ({trip.destination.airport})
            <UsersRound size={17} />
            {trip.members.length} {trip.members.length === 1 ? "person" : "people"}
          </div>
        </div>
        <MeetingMap
          compact
          animate
          travelers={trip.members.map((m) => ({ name: m.name, arrived: m.hasAnswered }))}
          destination={{ name: trip.destination.name, code: trip.destination.airport }}
          notes={plans ? [plans.dates] : []}
        />
      </section>
      {me && session && (
        <div className="trip-tabs" aria-label="Trip sections">
          <button type="button" aria-pressed={tab === "trip"} onClick={() => switchTab("trip")}>
            <CalendarDays size={18} />
            Trip
          </button>
          <button type="button" aria-pressed={tab === "expenses"} onClick={() => switchTab("expenses")}>
            <ReceiptText size={18} />
            Expenses
          </button>
        </div>
      )}
      {me && session && tab === "expenses" ? (
        <div className="ledger">
          <ExpensesPanel trip={trip} token={session.token} meId={me.id} />
        </div>
      ) : (
        <>
          {errorNotice}
          {booking?.chosen && (
            <BookingCard
              booking={booking}
              destination={trip.destination.airport}
              joined={Boolean(me)}
              isOrganizer={isOrganizer}
              onBooked={markBooked}
              onUnlock={() => choose(null)}
            />
          )}
          {plansSection}
          <div className="trip-grid">
            <div className="stack">
              {youSection}
              {waitingNotice}
            </div>
            <aside className="stack">
              <section className="glass card stack">
                <h2>Your group</h2>
                <p className="muted small">Organized by {isOrganizer ? "you" : organizer?.name}</p>
                <Members trip={trip} />
              </section>
              {shareSection}
              {organizerSection}
            </aside>
          </div>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page stack">{children}</main>;
}

function JoinCard({ onJoin, whatsappUrl }: { onJoin: (name: string) => Promise<void>; whatsappUrl?: string }) {
  const prefs = usePreferences();
  const [typedName, setName] = useState<string>();
  const name = typedName ?? prefs.name;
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
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your first name"
          required
          maxLength={60}
          autoComplete="given-name"
        />
      </label>
      {error && <p className="notice error">{error}</p>}
      <button className="btn primary block" disabled={busy || !name.trim()}>
        {busy ? <span className="spinner" /> : "Join"}
      </button>
      {whatsappUrl && (
        <p className="small muted" style={{ textAlign: "center", margin: 0 }}>
          Rather chat? <a href={whatsappUrl}>Join on WhatsApp</a>
        </p>
      )}
    </form>
  );
}

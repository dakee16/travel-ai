"use client";

import Image from "next/image";
import { Bookmark, LockKeyhole } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { DESTINATIONS, cover, features } from "@/lib/destinations";
import { savePreferences, usePreferences } from "@/lib/preferences";
import { Go, Mark, Station } from "@/components/brand";
import dynamic from "next/dynamic";
import { MeetingMap } from "@/components/MeetingMap";

const GlobeHero = dynamic(() => import("@/components/GlobeHero").then((m) => m.GlobeHero), {
  ssr: false,
  loading: () => <div className="globe" aria-hidden="true" />,
});
import { StartTripForm } from "@/components/StartTripForm";

const crew = [
  { name: "Maya", from: "JFK", lat: 40.64, lon: -73.78, side: "a" as const, arrived: true, said: "Free Apr 10–14 and 17–21. Wants a beach." },
  { name: "Sam", from: "ORD", lat: 41.98, lon: -87.9, side: "l" as const, arrived: true, said: "Free Apr 10–14. Budget: only Iko sees it." },
  { name: "Priya", from: "ATL", lat: 33.64, lon: -84.43, side: "l" as const, arrived: true, said: "Free Apr 10–14. Nonstop, please." },
  { name: "Leo", from: "LAX", lat: 33.94, lon: -118.41, side: "l" as const, arrived: true, said: "Free Apr 10–14 and 17–21. Quiet nights." },
  { name: "Ana", from: "MIA", lat: 25.79, lon: -80.29, side: "b" as const, arrived: true, said: "Free Apr 3–7 and 10–14. Her own bed." },
];
const lisbon = { name: "Lisbon", code: "LIS", lat: 38.77, lon: -9.13 };
const meetPoint = { lat: 41, lon: -43 };
const heroNotes = ["Everyone’s free Apr 10–14", "Under all five budgets"];

const chatter = [
  { who: "Sam", text: "ok but who is actually booking this", tilt: -2 },
  { who: "Priya", text: "I can do the 12th? maybe the 19th", tilt: 1.5 },
  { who: "Leo", text: "anything under 600 pls", tilt: -1 },
  { who: "Ana", text: "wait which airport are we flying from", tilt: 2 },
  { who: "Maya", text: "lisbon??? or cancún", tilt: -1.5 },
];

const heroTicket = (
  <div className="ticket ticket-sm">
    <span className="ticket-kicker">Plan B, best fit</span>
    <strong className="price">
      $812<small> each</small>
    </strong>
    <span className="small">4 nights in Alfama, flights included</span>
  </div>
);

function SavedPlace({ select }: { select: (name: string) => void }) {
  const name = useSearchParams().get("place");
  useEffect(() => {
    if (name && DESTINATIONS.some((d) => d.name === name)) {
      select(name);
      window.history.replaceState(null, "", "/#plan");
    }
  }, [name, select]);
  return null;
}

export default function Home() {
  const [place, setPlace] = useState("");
  const [error, setError] = useState(false);
  const { favorites } = usePreferences();
  const pick = useCallback((name: string) => {
    setPlace(name);
    document.getElementById("plan")?.scrollIntoView({ block: "start" });
  }, []);
  function toggle(name: string) {
    setError(
      !savePreferences({
        favorites: favorites.includes(name) ? favorites.filter((f) => f !== name) : [...favorites, name],
      }),
    );
  }

  return (
    <main className="home">
      <Suspense>
        <SavedPlace select={setPlace} />
      </Suspense>

      <section className="hero">
        <div className="frame hero-copy">
          <h1>The one in the group who actually plans the trip.</h1>
          <p className="lede">
            Iko is an AI travel assistant for group trips. It asks everyone what works for them, privately, then
            finds the dates, flights and stays that fit the whole group. You get three plans. You vote. You go.
          </p>
          <div className="hero-actions">
            <a className="btn primary big" href="#plan">
              <Go /> Start a trip
            </a>
            <a className="text-link" href="#whatsapp">
              Or text Iko on WhatsApp
            </a>
          </div>
        </div>
        <div className="globe-stage">
          <GlobeHero
            travelers={crew}
            destination={lisbon}
            meet={meetPoint}
            notes={heroNotes}
            ticket={heroTicket}
            fallback={
              <MeetingMap
                animate
                travelers={crew}
                destination={{ name: "Lisbon", code: "LIS" }}
                notes={heroNotes}
                ticket={heroTicket}
              />
            }
          />
        </div>
      </section>

      <div className="sheet">
      <section className="chat-section frame" aria-labelledby="chat-title">
        <div className="chat-copy">
          <h2 id="chat-title">Group trips die in the group chat.</h2>
          <p>
            Someone suggests a place. Two hundred messages later, nobody knows who’s free, what anyone can spend, or
            who’s booking. Iko takes those questions out of the chat and asks each person on their own.
          </p>
        </div>
        <div className="chat-collage">
          <figure className="print">
            <Image src="/people/group-selfie.webp" alt="Five friends taking a selfie on a sunny street" fill sizes="300px" />
            <figcaption>we did it!!</figcaption>
          </figure>
          <div className="chatter" aria-label="A busy group chat">
            <span className="unread">147 unread</span>
            {chatter.map((m) => (
              <p key={m.who} className="bubble" style={{ "--tilt": `${m.tilt}deg` } as CSSProperties}>
                <b>{m.who}</b>
                {m.text}
              </p>
            ))}
          </div>
          <div className="iko-says">
            <Mark size={30} />
            <p>Got answers from all five of you. Apr 10–14 works for everyone. Three trips are ready to vote on.</p>
          </div>
        </div>
      </section>

      <HowItWorks />

      <section id="whatsapp" className="wa-section frame" aria-labelledby="wa-title">
        <div className="wa-photo">
          <Image src="/people/two-phones.webp" alt="Two friends laughing at a phone" fill sizes="(max-width: 860px) 100vw, 55vw" />
        </div>
        <div className="wa-copy">
          <h2 id="wa-title">Rather text? Iko’s on WhatsApp.</h2>
          <p>
            Friends can join, answer, vote and get their booking links from a chat with Iko. No app to download and
            nothing to sign up for. Reply HELP any time to see what Iko can do.
          </p>
          <div className="phone" aria-label="Example WhatsApp chat with Iko">
            <p className="msg me">join K7D2QP</p>
            <p className="msg iko">Hi Sam! Maya’s planning Lisbon. Which dates work for you?</p>
            <div className="msg-buttons" aria-hidden="true">
              <span className="picked">Apr 10–14</span>
              <span>Apr 17–21</span>
            </div>
            <p className="msg iko">What’s your budget per person, all in? Only I see this.</p>
            <p className="msg me">900</p>
            <p className="msg iko">Got it. 4 of 5 have answered. I’ll message you when the plans are ready.</p>
          </div>
        </div>
      </section>

      <section id="rules" className="rules" aria-labelledby="rules-title">
        <div className="frame">
          <h2 id="rules-title">Iko’s house rules</h2>
          <p className="rules-intro">
            These aren’t settings. They’re built into how Iko works, and the code checks them on every plan.
          </p>
          <ul>
            <li>
              <h3>Your budget is yours.</h3>
              <p>Iko uses it to filter plans. Nobody else in the group ever sees it.</p>
            </li>
            <li>
              <h3>Iko never makes up a number.</h3>
              <p>
                Prices come from flight and stay searches, and the maths runs in code. Iko only writes the words, and
                a checker throws out any number it didn’t calculate. Estimates are labelled as estimates.
              </p>
            </li>
            <li>
              <h3>Iko never holds your money.</h3>
              <p>You book directly with airlines and stays, and settle up with friends in apps you already use.</p>
            </li>
            <li>
              <h3>Iko sticks to the trip.</h3>
              <p>It only talks about your trip, and only messages you about things the group is waiting on.</p>
            </li>
          </ul>
        </div>
      </section>

      <section id="explore" className="frame places" aria-labelledby="places-title">
        <div className="section-head">
          <h2 id="places-title">Where groups are heading</h2>
          <p>Tap a place to start a trip there. Iko searches flights from everyone’s home airport.</p>
        </div>
        {error && (
          <p role="alert" className="notice error">
            Enable browser storage to save places in My trips.
          </p>
        )}
        <ul className="place-grid">
          {features.slice(0, 6).map((f) => {
            const code = DESTINATIONS.find((d) => d.name === f.name)?.airport;
            return (
              <li key={f.name} className="place">
                <button className="place-photo" aria-label={"Start a trip to " + f.name} onClick={() => pick(f.name)}>
                  <Image src={cover(f.name)!} alt="" fill sizes="(max-width: 700px) 90vw, 33vw" />
                </button>
                <div className="place-label">
                  <span className="dot" aria-hidden="true" />
                  <span>
                    <strong>{f.name}</strong>
                    <small>
                      {f.region}
                      {code ? `, ${code}` : ""}
                    </small>
                  </span>
                  <button
                    className="round save"
                    aria-pressed={favorites.includes(f.name)}
                    aria-label={"Save " + f.name}
                    title="Save to My trips"
                    onClick={() => toggle(f.name)}
                  >
                    <Bookmark size={17} fill={favorites.includes(f.name) ? "currentColor" : "none"} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="plan" className="start-section" aria-labelledby="start-title">
        <div className="frame">
          <h2 id="start-title">Where’s the group going?</h2>
          <p className="start-sub">Pick a place and a few date ideas. You’ll get one link to drop in the group chat.</p>
          <StartTripForm place={place} setPlace={setPlace} />
          <p className="fine">
            <LockKeyhole size={15} /> Free, and nobody needs an account. Budgets stay private.
          </p>
        </div>
      </section>

      </div>

      <footer className="site-footer">
        <div className="frame">
          <div className="footer-mark">
            <Mark size={64} />
            <p className="wordmark">iko</p>
          </div>
          <div className="name-story">
            <p className="jp" lang="ja">
              行こう
            </p>
            <p>
              Iko means “let’s go” in Japanese. Its first character, 行, began as a drawing of a crossroads: the place
              where everyone’s roads meet. That’s the job.
            </p>
          </div>
          <nav className="footer-links" aria-label="Footer">
            <a href="#how">How it works</a>
            <a href="#whatsapp">WhatsApp</a>
            <a href="#rules">House rules</a>
            <a href="#plan">Start a trip</a>
          </nav>
          <p className="footer-fine">© 2026 Iko. Photos from Unsplash and Lummi.</p>
        </div>
      </footer>
    </main>
  );
}

const steps = [
  {
    title: "Start a trip and share one link",
    body: "Pick a place, suggest a few date ranges and drop the link in your group chat. Nobody needs an account.",
  },
  {
    title: "Everyone answers on their own",
    body: "Each person picks the dates that work, sets a budget and adds a home airport. Budgets stay between them and Iko.",
  },
  {
    title: "Iko does the maths",
    body: "It finds the dates most people can make, searches real flights from every home airport and prices the stays.",
  },
  {
    title: "Three plans, with the reasons",
    body: "A value pick, a best fit and a splurge. Each shows the cost per person, why Iko chose it and what you give up.",
  },
  {
    title: "Vote and lock it in",
    body: "Everyone votes. The organizer locks in the winner, and each person gets their own booking links.",
  },
  {
    title: "Split it fairly afterwards",
    body: "Log who paid for what. Iko works out who owes whom in the fewest payments, with Venmo, PayPal and Cash App links.",
  },
];

function HowItWorks() {
  const ref = useRef<HTMLOListElement>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = el.getBoundingClientRect();
        const mid = window.innerHeight * 0.55;
        setProgress(Math.min(1, Math.max(0, (mid - box.top) / box.height)));
      });
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return (
    <section id="how" className="how frame" aria-labelledby="how-title">
      <div className="section-head">
        <h2 id="how-title">How Iko gets you there</h2>
        <p>Six stops, from “we should go somewhere” to everyone booked and square.</p>
      </div>
      <ol ref={ref} className="line" style={{ "--progress": progress } as CSSProperties}>
        {steps.map((s, i) => (
          <li key={s.title} className={progress * steps.length > i + 0.15 ? "reached" : undefined}>
            <Station n={i + 1} />
            <div className="stop-copy">
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
            <div className="stop-art" aria-hidden="true">
              <StopArt step={i} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StopArt({ step }: { step: number }) {
  switch (step) {
    case 0:
      return (
        <div className="link-preview">
          <span className="who">Maya</span>
          <p>Lisbon in April? Add your dates here</p>
          <span className="preview">
            <Mark size={22} />
            <span>
              <strong>Lisbon with the crew</strong>
              <small>Iko trip link</small>
            </span>
          </span>
        </div>
      );
    case 1:
      return (
        <div className="note-stack">
          <p className="sticky">
            Apr 10–14 works!
            <br />
            under $900
            <br />
            from ORD
            <span className="sign">Sam</span>
          </p>
          <span className="lock">
            <LockKeyhole size={14} /> Only Iko sees Sam’s budget
          </span>
        </div>
      );
    case 2:
      return (
        <div className="overlap">
          <div className="overlap-head">
            <span />
            <span>Apr 3–7</span>
            <span className="hit">Apr 10–14</span>
            <span>Apr 17–21</span>
          </div>
          {crew.map((c, i) => (
            <div key={c.name} className="overlap-row">
              <span>{c.name}</span>
              {[i % 2 === 0, true, i !== 3].map((free, j) => (
                <i key={j} className={(free ? "free" : "") + (j === 1 ? " hit" : "")} style={{ "--c": `var(--line-${i})` } as CSSProperties} />
              ))}
            </div>
          ))}
          <p className="overlap-foot">Five of five can make Apr 10–14</p>
        </div>
      );
    case 3:
      return (
        <div className="ticket-fan">
          {[
            ["Value", "$640"],
            ["Best fit", "$812"],
            ["Splurge", "$1,190"],
          ].map(([role, price]) => (
            <div key={role} className="ticket ticket-sm">
              <span className="ticket-kicker">{role}</span>
              <strong className="price">{price}</strong>
            </div>
          ))}
        </div>
      );
    case 4:
      return (
        <div className="vote-card">
          <div className="vote-row">
            <strong>Best fit</strong>
            <span className="dots">
              {[0, 1, 2, 3].map((i) => (
                <i key={i} style={{ background: `var(--line-${i})` }} />
              ))}
            </span>
          </div>
          <div className="vote-row dim">
            <strong>Value</strong>
            <span className="dots">
              <i style={{ background: "var(--line-4)" }} />
            </span>
          </div>
          <p className="locked">Locked in by Maya</p>
        </div>
      );
    default:
      return (
        <div className="settle">
          <p>
            <b>Sam</b> pays <b>Maya</b> <span className="price">$46</span>
          </p>
          <div className="chips">
            <span className="chip">Venmo</span>
            <span className="chip">Cash App</span>
            <span className="chip">PayPal</span>
          </div>
        </div>
      );
  }
}

"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRight, ArrowUp, Bookmark, LockKeyhole } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { DESTINATIONS, cover, features } from "@/lib/destinations";
import { savePreferences, usePreferences } from "@/lib/preferences";
import { Go, Mark, Station } from "@/components/brand";
import { Intro } from "@/components/Intro";
import { MeetingMap } from "@/components/MeetingMap";
import { PhoneChat } from "@/components/PhoneChat";
import { Phyllotaxis } from "@/components/Phyllotaxis";
import { SplitFlap } from "@/components/SplitFlap";
import { StartTripForm } from "@/components/StartTripForm";
import { Words } from "@/components/Words";

const GlobeHero = dynamic(() => import("@/components/GlobeHero").then((m) => m.GlobeHero), {
  ssr: false,
  loading: () => <div className="globe" aria-hidden="true" />,
});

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

const whatsapp = [
  { from: "me" as const, text: "join K7D2QP" },
  { from: "iko" as const, text: "Hi Sam! Maya’s planning Lisbon. Which dates work for you?" },
  { from: "buttons" as const, options: ["Apr 10–14", "Apr 17–21"], picked: 0 },
  { from: "iko" as const, text: "What’s your budget per person, all in? Only I see this." },
  { from: "me" as const, text: "900" },
  { from: "iko" as const, text: "Got it. 4 of 5 have answered. I’ll message you when the plans are ready." },
];

const rules = [
  ["Your budget is yours.", "Iko uses it to filter plans. Nobody else in the group ever sees it."],
  [
    "Iko never makes up a number.",
    "Prices come from flight and stay searches, and the maths runs in code. Iko only writes the words, and a checker throws out any number it didn’t calculate. Estimates are labelled as estimates.",
  ],
  ["Iko never holds your money.", "You book directly with airlines and stays, and settle up with friends in apps you already use."],
  ["Iko sticks to the trip.", "It only talks about your trip, and only messages you about things the group is waiting on."],
] as const;

/** The departure board shows short names; each maps to a place the form knows. */
const board = features.map((f) => f.name);
const boardLabel = (name: string) => name.replace(" City", "");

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
      <Intro />
      <Suspense>
        <SavedPlace select={setPlace} />
      </Suspense>

      <section className="hero">
        <div className="frame hero-copy">
          <h1>
            <Words text="The one in the group who actually plans the trip." />
          </h1>
          <p className="lede">
            Iko is an AI travel assistant for group trips. It asks everyone what works for them, privately, then
            finds the dates, flights and stays that fit the whole group. You get three plans. You vote. You go.
          </p>
          <div className="hero-actions">
            <a className="btn primary big" href="#plan" data-magnetic>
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
          <div className="chat-copy" data-reveal>
            <h2 id="chat-title">
              <Words text="Group trips die in the group chat." />
            </h2>
            <p className="rv">
              Someone suggests a place. Two hundred messages later, nobody knows who’s free, what anyone can spend, or
              who’s booking. Iko takes those questions out of the chat and asks each person on their own.
            </p>
          </div>
          <div className="chat-collage" data-reveal>
            <figure className="print">
              <span className="tape" aria-hidden="true" />
              <Image src="/people/group-selfie.webp" alt="Five friends taking a selfie on a sunny street" fill sizes="300px" />
              <figcaption>we did it!!</figcaption>
            </figure>
            <div className="chatter" aria-label="A busy group chat">
              <span className="unread" aria-label="147 unread">
                <i aria-hidden="true" />
              </span>
              {chatter.map((m, i) => (
                <p key={m.who} className="bubble" style={{ "--tilt": `${m.tilt}deg`, "--i": i } as CSSProperties}>
                  <b style={{ color: `var(--line-${i})` }}>{m.who}</b>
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
          <div data-reveal>
            <div className="wa-photo graded">
              <Image src="/people/two-phones.webp" alt="Two friends laughing at a phone" fill sizes="(max-width: 860px) 100vw, 55vw" />
            </div>
          </div>
          <div className="wa-copy" data-reveal>
            <h2 id="wa-title">
              <Words text="Rather text? Iko’s on WhatsApp." />
            </h2>
            <p className="rv">
              Friends can join, answer, vote and get their booking links from a chat with Iko. No app to download and
              nothing to sign up for. Reply HELP any time to see what Iko can do.
            </p>
            <PhoneChat lines={whatsapp} label="Example WhatsApp chat with Iko" />
          </div>
        </section>

        <section id="rules" className="rules" aria-labelledby="rules-title">
          <div className="frame">
            <div data-reveal>
              <h2 id="rules-title" className="scribbled">
                <Words text="Iko’s house rules" />
                <svg viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M3 8.5C38 3 71 12.5 112 6.5s86-5 122 1.5c22 4 44 1.5 63-2" />
                </svg>
              </h2>
              <p className="rules-intro rv">
                These aren’t settings. They’re built into how Iko works, and the code checks them on every plan.
              </p>
            </div>
            <ul data-reveal>
              {rules.map(([title, body], i) => (
                <li key={title} style={{ "--i": i } as CSSProperties}>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <Places pick={pick} favorites={favorites} toggle={toggle} error={error} />

        <section id="plan" className="start-section" aria-labelledby="start-title">
          <Phyllotaxis />
          <div className="frame">
            <div className="start-top" data-reveal>
              <div>
                <h2 id="start-title">
                  <Words text="Where’s the group going?" />
                </h2>
                <p className="start-sub rv">
                  Pick a place and a few date ideas. You’ll get one link to drop in the group chat.
                </p>
              </div>
              <div className="board rv">
                <p className="board-note">Can’t decide? Take the next one out.</p>
                <SplitFlap places={board.map(boardLabel)} onPick={(label) => setPlace(board.find((b) => boardLabel(b) === label) ?? "")} />
                <p className="board-hint">Press the board to plan a trip to the place it’s showing.</p>
              </div>
            </div>
            <StartTripForm place={place} setPlace={setPlace} />
            <p className="fine">
              <LockKeyhole size={15} /> Free, and nobody needs an account. Budgets stay private.
            </p>
          </div>
        </section>
      </div>

      <footer className="site-footer" data-reveal>
        <div className="footer-lines" aria-hidden="true">
          <svg viewBox="0 0 1200 120" preserveAspectRatio="none">
            <path d="M0 14h330c60 0 96 46 150 46h120" style={{ stroke: "var(--line-0)" }} />
            <path d="M0 60h600" style={{ stroke: "var(--line-1)" }} />
            <path d="M0 106h330c60 0 96-46 150-46h120" style={{ stroke: "var(--line-2)" }} />
            <path d="M600 60h600" style={{ stroke: "var(--ao)" }} />
          </svg>
          <span className="footer-station" />
        </div>
        <div className="frame footer-grid">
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
            <a href="#explore">Places</a>
            <a href="#plan">Start a trip</a>
          </nav>
          <div className="footer-side">
            <LocalTime />
            <button type="button" className="to-top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
              <span className="round" aria-hidden="true">
                <ArrowUp size={18} />
              </span>
              Back to the top
            </button>
          </div>
        </div>
        <p className="wordmark-xl" aria-hidden="true">
          {"iko".split("").map((ch, i) => (
            <span key={i} style={{ "--i": i } as CSSProperties}>
              {ch}
            </span>
          ))}
        </p>
        <p className="footer-fine frame">© 2026 Iko. Photos from Unsplash and Lummi.</p>
      </footer>
    </main>
  );
}

/** Your own clock, because "any hour" should mean yours. Filled in after load so the server never guesses. */
function LocalTime() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const read = () => setNow(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    read();
    const timer = setInterval(read, 20000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="footer-now">
      <span className="live" aria-hidden="true" />
      {now ? `It’s ${now} where you are.` : "Whatever time it is where you are,"} <span>Iko’s around.</span>
    </p>
  );
}

/** Places sit on a rail that runs off the right edge. Drag it, swipe it, or use the arrows. */
function Places({
  pick,
  favorites,
  toggle,
  error,
}: {
  pick: (name: string) => void;
  favorites: string[];
  toggle: (name: string) => void;
  error: boolean;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<"start" | "middle" | "end">("start");
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    let drag: { x: number; left: number; moved: boolean; v: number; t: number } | null = null;
    let glide = 0;
    let swallow = false;
    const read = () => {
      const max = el.scrollWidth - el.clientWidth;
      const at = max > 0 ? el.scrollLeft / max : 0;
      track.current?.style.setProperty("--at", at.toFixed(4));
      setEdge(at < 0.01 ? "start" : at > 0.99 ? "end" : "middle");
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      cancelAnimationFrame(glide);
      drag = { x: e.clientX, left: el.scrollLeft, moved: false, v: 0, t: e.timeStamp };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 6) {
        drag.moved = true;
        el.classList.add("dragging");
      }
      if (!drag.moved) return;
      const before = el.scrollLeft;
      el.scrollLeft = drag.left - dx;
      const dt = Math.max(1, e.timeStamp - drag.t);
      drag.v = 0.7 * drag.v + 0.3 * ((el.scrollLeft - before) / dt);
      drag.t = e.timeStamp;
    };
    const up = () => {
      if (!drag) return;
      if (drag.moved) {
        swallow = true;
        setTimeout(() => (swallow = false), 0);
        let v = Math.max(-55, Math.min(55, drag.v * 14));
        const coast = () => {
          el.scrollLeft += v;
          v *= 0.93;
          if (Math.abs(v) > 0.4) glide = requestAnimationFrame(coast);
        };
        if (!document.documentElement.classList.contains("reduce")) coast();
      }
      el.classList.remove("dragging");
      drag = null;
    };
    const click = (e: MouseEvent) => {
      if (!swallow) return;
      e.preventDefault();
      e.stopPropagation();
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    el.addEventListener("pointerdown", down);
    el.addEventListener("click", click, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("resize", read);
    return () => {
      cancelAnimationFrame(glide);
      el.removeEventListener("scroll", read);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("click", click, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("resize", read);
    };
  }, []);
  const nudge = (dir: 1 | -1) => {
    const el = rail.current;
    const card = el?.querySelector<HTMLElement>(".place");
    if (el && card) el.scrollBy({ left: dir * (card.offsetWidth + 21) * 2, behavior: "smooth" });
  };

  return (
    <section id="explore" className="places" aria-labelledby="places-title">
      <div className="frame places-head" data-reveal>
        <div className="section-head">
          <h2 id="places-title">
            <Words text="Where groups are heading" />
          </h2>
          <p className="rv">Tap a place to start a trip there. Iko searches flights from everyone’s home airport.</p>
        </div>
        <div className="rail-nav rv">
          <button type="button" className="round" aria-label="Earlier places" disabled={edge === "start"} onClick={() => nudge(-1)}>
            <ArrowLeft size={19} />
          </button>
          <button type="button" className="round" aria-label="More places" disabled={edge === "end"} onClick={() => nudge(1)}>
            <ArrowRight size={19} />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error frame">
          Enable browser storage to save places in My trips.
        </p>
      )}
      <ul className="place-rail" ref={rail} data-reveal>
        {features.map((f, i) => {
          const code = DESTINATIONS.find((d) => d.name === f.name)?.airport;
          const saved = favorites.includes(f.name);
          return (
            <li key={f.name} className="place" style={{ "--i": i } as CSSProperties}>
              <button
                className="place-photo graded"
                aria-label={"Start a trip to " + f.name}
                data-cursor={"Plan " + boardLabel(f.name)}
                onClick={() => pick(f.name)}
              >
                <Image src={cover(f.name)!} alt="" fill sizes="(max-width: 700px) 78vw, 360px" draggable={false} />
                {code && <span className="place-code">{code}</span>}
              </button>
              <div className="place-label">
                <span className="dot" aria-hidden="true" />
                <span>
                  <strong>{f.name}</strong>
                  <small>{f.region}</small>
                </span>
                <button
                  className="round save"
                  aria-pressed={saved}
                  aria-label={"Save " + f.name}
                  title="Save to My trips"
                  onClick={() => toggle(f.name)}
                >
                  <Bookmark size={17} fill={saved ? "currentColor" : "none"} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="frame">
        <div className="rail-track" ref={track} aria-hidden="true">
          <span />
        </div>
      </div>
    </section>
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

/**
 * The line fills and the train moves with the page. This runs on scroll, so it
 * stays out of React: positions are measured once (and again when the page
 * resizes), and each frame only writes two transforms.
 */
function HowItWorks() {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fill = el.querySelector<HTMLElement>(".rail-fill");
    const train = el.querySelector<HTMLElement>(".train");
    const stops = [...el.querySelectorAll<HTMLElement>("li.stop")];
    let top = 0;
    let height = 1;
    let reached = -1;
    let at = -1;
    let frame = 0;
    const update = () => {
      frame = 0;
      const p = Math.min(1, Math.max(0, (window.scrollY + window.innerHeight * 0.55 - top) / height));
      if (Math.abs(p - at) > 0.0004) {
        at = p;
        if (fill) fill.style.transform = `scaleY(${p.toFixed(4)})`;
        if (train) train.style.transform = `translateY(${((height - 64) * p).toFixed(1)}px)`;
      }
      const count = stops.filter((_, i) => p * stops.length > i + 0.15).length;
      if (count !== reached) {
        reached = count;
        stops.forEach((stop, i) => stop.classList.toggle("reached", i < count));
      }
    };
    const measure = () => {
      const box = el.getBoundingClientRect();
      top = box.top + window.scrollY;
      height = Math.max(1, box.height);
      at = -1;
      update();
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    measure();
    // Anything that changes the page's height (fonts, photos, a resize) can move the line.
    const sizes = new ResizeObserver(measure);
    sizes.observe(document.body);
    window.addEventListener("scroll", queue, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener("scroll", queue);
    };
  }, []);
  return (
    <section id="how" className="how frame" aria-labelledby="how-title">
      <div className="section-head" data-reveal>
        <h2 id="how-title">
          <Words text="How Iko gets you there" />
        </h2>
        <p className="rv">Six stops, from “we should go somewhere” to everyone booked and square.</p>
      </div>
      <ol ref={ref} className="line">
        <li className="rail-fill" aria-hidden="true" role="presentation" />
        <li className="train" aria-hidden="true" role="presentation" />
        {steps.map((s, i) => (
          <li key={s.title} className="stop">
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

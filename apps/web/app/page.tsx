"use client";

import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  CheckCheck,
  Link2,
  LockKeyhole,
  MapPin,
  Sparkles,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Logo } from "@/components/Header";
import { StartTripForm } from "@/components/StartTripForm";
import { features, cover } from "@/lib/destinations";
import { savePreferences, usePreferences } from "@/lib/preferences";

const slides = [
  { label: "Positano, Italy", place: "Positano" },
  { label: "Cappadocia, Türkiye", place: "Cappadocia" },
  { label: "Oʻahu, Hawaii", place: "Honolulu" },
];
const steps = [
  {
    Icon: Link2,
    title: "Share one link",
    body: "Pick a destination and suggest dates. Send the link to your group chat. Nobody needs an account.",
  },
  {
    Icon: LockKeyhole,
    title: "Everyone answers privately",
    body: "Each traveler adds their airport, budget and must-haves. Iko keeps individual budgets private.",
  },
  {
    Icon: CheckCheck,
    title: "Vote on three plans",
    body: "Compare flights, stays and trade-offs. Vote for your favorite, book your part and split expenses together.",
  },
];

function SavedPlace({ select }: { select: (name: string) => void }) {
  const name = useSearchParams().get("place");
  useEffect(() => {
    if (name && cover(name)) {
      select(name);
      window.history.replaceState(null, "", "/#plan");
    }
  }, [name, select]);
  return null;
}

export default function Home() {
  const [index, setIndex] = useState(0);
  const [place, setPlace] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(false);
  const { favorites } = usePreferences();
  const current = slides[index]!;
  function toggle(name: string) {
    setError(
      !savePreferences({
        favorites: favorites.includes(name) ? favorites.filter((f) => f !== name) : [...favorites, name],
      }),
    );
  }
  return (
    <main>
      <Suspense>
        <SavedPlace select={setPlace} />
      </Suspense>
      <section id="plan">
        <div className="scene" aria-hidden="true">
          <Image key={current.place} src={cover(current.place)!} alt="" fill unoptimized priority />
        </div>
        <div className="frame hero">
          <div className="hero-copy">
            <p className="kicker">
              <Sparkles size={17} /> AI group trip planner
            </p>
            <h1>
              Out of the chat.
              <br />
              <em>Into the world.</em>
            </h1>
            <p className="tagline">
              Share one link. Iko turns everyone’s dates, budgets and preferences into three travel plans you can vote
              on.
            </p>
          </div>
          <div className="slide-controls">
            <button
              className="location"
              aria-live="polite"
              onClick={() => setPlace(current.place)}
              title={"Plan a trip to " + current.place}
            >
              <MapPin size={16} />
              {current.label}
            </button>
            <button
              className="round"
              aria-label="Previous scene"
              onClick={() => setIndex((index + slides.length - 1) % slides.length)}
            >
              <ArrowLeft size={18} />
            </button>
            <button className="round" aria-label="Next scene" onClick={() => setIndex((index + 1) % slides.length)}>
              <ArrowRight size={18} />
            </button>
          </div>
          <StartTripForm place={place} setPlace={setPlace} />
        </div>
      </section>
      <section id="explore" className="frame">
        <div className="section-head row spread">
          <h2>Popular destinations</h2>
          <button className="quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : "View all"}
            <ArrowRight size={17} />
          </button>
        </div>
        {error && (
          <p role="alert" className="notice error">
            Enable browser storage to save places in My trips.
          </p>
        )}
        <div className="gallery">
          {features.slice(0, expanded ? features.length : 4).map((f) => (
            <article key={f.name} className="place reveal">
              <button className="postcard" aria-label={"Plan a trip to " + f.name} onClick={() => setPlace(f.name)}>
                <Image src={cover(f.name)!} alt="" fill unoptimized />
                <span>
                  <strong>{f.name}</strong>
                  <small>{f.region}</small>
                </span>
                <ArrowUpRight className="go" />
              </button>
              <button
                className="round save"
                aria-pressed={favorites.includes(f.name)}
                aria-label={"Save " + f.name}
                title="Save to My trips"
                onClick={() => toggle(f.name)}
              >
                <Bookmark size={17} fill={favorites.includes(f.name) ? "currentColor" : "none"} />
              </button>
            </article>
          ))}
        </div>
      </section>
      <section className="frame reveal" id="how">
        <h2>How it works</h2>
        <div className="steps">
          {steps.map(({ Icon, title, body }, i) => (
            <div className="step" key={title}>
              <div className="row spread">
                <Icon />
                <span>0{i + 1}</span>
              </div>
              <h3>{title}</h3>
              <p className="muted">{body}</p>
            </div>
          ))}
        </div>
      </section>
      <footer className="frame row spread">
        <Logo />
        <a href="#plan" className="quiet">
          Plan a trip <ArrowUpRight size={17} />
        </a>
      </footer>
    </main>
  );
}

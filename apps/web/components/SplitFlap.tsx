"use client";

import { useEffect, useRef, useState } from "react";

const DRUM = " ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();

/**
 * A split-flap departure board. Each cell flips forward through the alphabet
 * until it lands on its letter, the way the real boards do. It cycles through
 * the places while it's on screen; pressing it picks the place it's showing.
 */
export function SplitFlap({ places, onPick }: { places: string[]; onPick: (place: string) => void }) {
  const size = Math.max(...places.map((p) => p.length));
  const cells = (word: string) => plain(word).padEnd(size, " ").split("");
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(() => cells(places[0] ?? ""));
  const host = useRef<HTMLButtonElement>(null);
  const live = useRef({ shown, index, visible: false, paused: false });
  live.current.shown = shown;
  live.current.index = index;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const moving = () => document.documentElement.classList.contains("motion");
    const io = new IntersectionObserver(([entry]) => (live.current.visible = Boolean(entry?.isIntersecting)), { threshold: 0.4 });
    io.observe(el);
    const next = setInterval(() => {
      const state = live.current;
      if (!state.visible || state.paused || !moving() || document.hidden) return;
      setIndex((state.index + 1) % places.length);
    }, 3400);
    return () => {
      io.disconnect();
      clearInterval(next);
    };
  }, [places.length]);

  useEffect(() => {
    const goal = cells(places[index] ?? "");
    if (!document.documentElement.classList.contains("motion")) {
      setShown(goal);
      return;
    }
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      const now = live.current.shown;
      let done = true;
      const step = now.map((ch, i) => {
        if (ch === goal[i]) return ch;
        done = false;
        if (tick < i * 1.5) return ch;
        return DRUM[(Math.max(0, DRUM.indexOf(ch)) + 1) % DRUM.length]!;
      });
      if (done) clearInterval(timer);
      else setShown(step);
    }, 42);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const place = places[index] ?? "";
  return (
    <button
      type="button"
      ref={host}
      className="flap-board"
      aria-label={`Next departure: ${place}. Start a trip there.`}
      onClick={() => onPick(place)}
      onPointerEnter={() => (live.current.paused = true)}
      onPointerLeave={() => (live.current.paused = false)}
      onFocus={() => (live.current.paused = true)}
      onBlur={() => (live.current.paused = false)}
    >
      <span className="flap-row" aria-hidden="true">
        {shown.map((ch, i) => (
          <span key={i} className="flap">
            <b key={ch}>{ch}</b>
          </span>
        ))}
      </span>
    </button>
  );
}

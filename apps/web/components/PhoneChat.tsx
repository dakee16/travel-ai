"use client";

import { useEffect, useRef, useState } from "react";
import { Mark } from "./brand";

type Line = { from: "me" | "iko"; text: string } | { from: "buttons"; options: string[]; picked: number };

/**
 * The WhatsApp example. When it scrolls into view the conversation plays out:
 * Iko "types" before each of its messages. With reduced motion (or no
 * JavaScript) the whole chat is simply there.
 */
export function PhoneChat({ lines, label }: { lines: Line[]; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  // sent: how many lines are out. typing: the next line is Iko's and it's on its way.
  const [sent, setSent] = useState(lines.length);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el || !document.documentElement.classList.contains("motion")) return;
    setSent(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        let at = 350;
        lines.forEach((line, i) => {
          if (line.from === "iko") {
            timers.push(setTimeout(() => setTyping(true), at));
            at += 900;
          } else at += line.from === "me" ? 650 : 500;
          timers.push(
            setTimeout(() => {
              setTyping(false);
              setSent(i + 1);
            }, at),
          );
          at += 350;
        });
      },
      { threshold: 0.45 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
      setSent(lines.length);
      setTyping(false);
    };
  }, [lines]);

  return (
    <div className="phone" ref={host} aria-label={label}>
      <div className="phone-bar" aria-hidden="true">
        <span className="phone-avatar">
          <Mark size={20} />
        </span>
        <span>
          <strong>Iko</strong>
          <small>{typing ? "typing…" : "online"}</small>
        </span>
      </div>
      {lines.map((line, i) => {
        const state = i < sent ? " sent" : i === sent && typing ? " typing" : " unsent";
        return line.from === "buttons" ? (
          <div key={i} className={"msg-buttons" + state} aria-hidden="true">
            {line.options.map((option, j) => (
              <span key={option} className={j === line.picked ? "picked" : undefined}>
                {option}
              </span>
            ))}
          </div>
        ) : (
          <p key={i} className={`msg ${line.from}${state}`}>
            <span>{line.text}</span>
            {line.from === "iko" && (
              <i className="dots-typing" aria-hidden="true">
                <i />
                <i />
                <i />
              </i>
            )}
          </p>
        );
      })}
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { Mark } from "./brand";

/**
 * The opening, once per tab: three lines draw in, meet at Iko's station, and
 * the curtain lifts. It is CSS from start to finish, so it clears itself even
 * if scripts never load. This component only remembers that it has played.
 */
export function Intro() {
  useEffect(() => {
    try {
      sessionStorage.setItem("iko:intro", "1");
    } catch {
      /* private mode: it just plays again next time */
    }
    const done = setTimeout(() => document.documentElement.classList.add("seen"), 2600);
    return () => clearTimeout(done);
  }, []);
  return (
    <div className="intro" aria-hidden="true">
      <div className="intro-lockup">
        <Mark size={89} />
        <span className="intro-word">
          {"iko".split("").map((ch, i) => (
            <span key={i}>
              <b style={{ animationDelay: `${0.5 + i * 0.07}s` }}>{ch}</b>
            </span>
          ))}
        </span>
      </div>
      <p className="intro-foot">
        <span lang="ja">行こう</span>
        <span>Let’s go.</span>
      </p>
    </div>
  );
}

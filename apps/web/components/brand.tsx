import Link from "next/link";
import type { CSSProperties } from "react";

/**
 * The Iko mark: three travelers' lines merge and arrive at one station.
 * Line colours are the first three traveler colours; the station is Iko's ao.
 */
export function Mark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" className={"mark" + (className ? " " + className : "")}>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4.6">
        <path pathLength={1} d="M4.5 9h5.8c1.4 0 2.7.5 3.6 1.5l7.6 7.6c1 1 2.3 1.9 3.7 1.9H27" style={{ stroke: "var(--line-0)" }} />
        <path pathLength={1} d="M4.5 20H27" style={{ stroke: "var(--line-1)" }} />
        <path pathLength={1} d="M4.5 31h5.8c1.4 0 2.7-.5 3.6-1.5l7.6-7.6c1-1 2.3-1.9 3.7-1.9H27" style={{ stroke: "var(--line-2)" }} />
      </g>
      <circle cx="31" cy="20" r="6.2" style={{ fill: "var(--ao)" }} stroke="currentColor" strokeWidth="3.2" />
    </svg>
  );
}

export function Logo({ size = 34 }: { size?: number }) {
  return (
    <Link className="logo" aria-label="Iko home" href="/">
      <Mark size={size} />
      <span>iko</span>
    </Link>
  );
}

/** A station dot that stretches into a line when its button is hovered: "go". */
export function Go() {
  return <span className="go" aria-hidden="true" />;
}

/** Station numbering, the way Japanese rail lines label stops: line code over number. */
export function Station({ n, color = "var(--ao)" }: { n: number; color?: string }) {
  return (
    <span className="station" style={{ "--c": color } as CSSProperties} aria-hidden="true">
      <small>IK</small>
      <b>{String(n).padStart(2, "0")}</b>
    </span>
  );
}

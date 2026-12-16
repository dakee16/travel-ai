import type { CSSProperties, ReactNode } from "react";

export interface Traveler {
  name: string;
  /** Home airport, when it can be shown. */
  from?: string;
  /** Answered, so their line has reached Iko. */
  arrived: boolean;
}

interface Props {
  travelers: Traveler[];
  destination: { name: string; code?: string };
  /** Iko's notes along its line, e.g. "Everyone's free Apr 10–14". */
  notes?: string[];
  /** Printed under the destination station. */
  ticket?: ReactNode;
  /** Draw the lines in on first paint. */
  animate?: boolean;
  compact?: boolean;
  className?: string;
}

const W = 720;

/**
 * The meeting map: each traveler is a coloured line from their home airport.
 * Lines bend at 45°, the way transit maps do, and meet at one point where
 * Iko's line takes over and runs to the destination.
 */
export function MeetingMap({ travelers, destination, notes = [], ticket, animate = false, compact = false, className }: Props) {
  const n = Math.max(travelers.length, 1);
  const gap = compact ? 52 : 74;
  const pad = compact ? 44 : 56;
  const H = Math.max(compact ? 200 : 300, pad * 2 + (n - 1) * gap);
  const ty = H / 2;
  const x0 = compact ? 128 : 134;
  const lane = Math.min(7, 36 / Math.max(n - 1, 1));
  const rows = travelers.map((t, i) => {
    const y = pad + i * gap + (H - pad * 2 - (n - 1) * gap) / 2;
    const off = (i - (n - 1) / 2) * lane;
    return { ...t, y, off, color: `var(--line-${i % 7})` };
  });
  const maxDy = Math.max(0, ...rows.map((r) => Math.abs(r.y - (ty + r.off))));
  const maxOff = Math.max(0, ...rows.map((r) => Math.abs(r.off)));
  const xe = x0 + 26 + maxDy;
  const xm = xe + 22;
  const xp = xm + maxOff + 4;
  const xd = W - 74;
  const anyArrived = rows.some((r) => r.arrived);

  const route = (r: (typeof rows)[number]) => {
    const ly = ty + r.off;
    const turn = xe - Math.abs(r.y - ly);
    return `M${x0} ${r.y}H${turn}L${xe} ${ly}H${xm}L${xm + Math.abs(r.off)} ${ty}H${xp}`;
  };
  const pct = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

  return (
    <figure
      className={["meeting-map", animate ? "animate" : "", compact ? "compact" : "", className ?? ""].join(" ").trim()}
      style={{ aspectRatio: `${W} / ${H}` }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={describe(travelers, destination.name)}>
        <g className="mm-lines" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {rows.map((r, i) =>
            r.arrived ? (
              <path
                key={i}
                d={route(r)}
                strokeWidth={compact ? 5 : 7}
                pathLength={1}
                style={{ stroke: r.color, "--i": i } as CSSProperties}
              />
            ) : (
              <g key={i} className="mm-waiting" style={{ "--i": i } as CSSProperties}>
                <path d={route(r)} strokeWidth={compact ? 3 : 4} strokeDasharray="1 10" style={{ stroke: "var(--ink-soft)" }} />
                <path d={`M${x0} ${r.y}H${x0 + 34}`} strokeWidth={compact ? 5 : 6} style={{ stroke: r.color }} />
              </g>
            ),
          )}
        </g>
        <path
          className={"mm-trunk" + (anyArrived ? "" : " idle")}
          d={`M${xp} ${ty}H${xd}`}
          strokeWidth={compact ? 10 : 13}
          strokeLinecap="round"
          strokeDasharray={anyArrived ? undefined : "1 14"}
          pathLength={anyArrived ? 1 : undefined}
          fill="none"
          style={{ stroke: anyArrived ? "var(--ao)" : "var(--ink-soft)" }}
        />
        {rows.map((r, i) => (
          <g key={i} className="mm-origin" style={{ "--i": i } as CSSProperties}>
            <circle
              cx={x0}
              cy={r.y}
              r={compact ? 6 : 7.5}
              strokeWidth={compact ? 3.5 : 4}
              style={{ fill: "var(--surface)", stroke: r.color }}
            />
            <text className="mm-name" x={x0 - 20} y={r.from ? r.y - 2 : r.y + 7} textAnchor="end">
              {r.name}
            </text>
            {r.from && (
              <text className="mm-code" x={x0 - 20} y={r.y + 20} textAnchor="end">
                {r.from}
              </text>
            )}
          </g>
        ))}
        <g className="mm-meet">
          <rect
            x={xp - 15}
            y={ty - (compact ? 20 : 26)}
            width={30}
            height={compact ? 40 : 52}
            rx={15}
            strokeWidth={4}
            style={{ fill: "var(--surface)", stroke: anyArrived ? "var(--ink)" : "var(--ink-soft)" }}
          />
          <circle cx={xp} cy={ty} r={5} style={{ fill: anyArrived ? "var(--ao)" : "var(--ink-soft)" }} />
        </g>
        <g className="mm-dest">
          <circle
            cx={xd}
            cy={ty}
            r={compact ? 15 : 19}
            strokeWidth={compact ? 5 : 6}
            style={{ fill: "var(--surface)", stroke: "var(--ink)" }}
          />
          <circle cx={xd} cy={ty} r={compact ? 5 : 6.5} style={{ fill: "var(--ink)" }} />
        </g>
      </svg>
      <span className="mm-iko" style={pct(xp, ty + (compact ? 22 : 30))}>
        iko
      </span>
      <span className="mm-dest-label" style={pct(xd, ty - (compact ? 22 : 30))}>
        {destination.name}
        {destination.code && <small>{destination.code}</small>}
      </span>
      {notes.map((note, i) => (
        <span key={note} className={"mm-note n" + i} style={pct((xp + xd) / 2 - 24, ty - (compact ? 22 : 34) - (notes.length - 1 - i) * (compact ? 34 : 40))}>
          {note}
        </span>
      ))}
      {ticket && (
        <div className="mm-ticket" style={pct(xd, ty + (compact ? 26 : 34))}>
          {ticket}
        </div>
      )}
    </figure>
  );
}

function describe(travelers: Traveler[], destination: string) {
  const arrived = travelers.filter((t) => t.arrived).length;
  return `${travelers.length} ${travelers.length === 1 ? "traveler" : "travelers"} heading to ${destination}. ${arrived} of ${travelers.length} have answered, and their lines meet at Iko.`;
}

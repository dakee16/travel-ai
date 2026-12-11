import type { PublicTrip } from "@/lib/api";
import { initials } from "@/lib/format";

const COLORS = ["var(--coral)", "var(--violet)", "var(--gold)", "var(--teal)"];

export function Members({ trip }: { trip: PublicTrip }) {
  const answered = trip.members.filter((m) => m.hasAnswered).length;
  const total = trip.members.length;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row spread">
        <div className="avatars" aria-label={`${total} people on this trip`}>
          {trip.members.map((m, i) => (
            <span
              key={m.id}
              className={`avatar${m.hasAnswered ? "" : " waiting"}`}
              style={{ background: COLORS[i % COLORS.length] }}
              title={`${m.name}${m.role === "organizer" ? " (organizer)" : ""}${m.hasAnswered ? "" : ", hasn't answered yet"}`}
            >
              {initials(m.name)}
            </span>
          ))}
        </div>
        <span className="small muted">
          <b className={answered === total ? "done" : undefined}>{answered}</b> of {total} added their details
        </span>
      </div>
      <div className="progress" aria-hidden="true">
        <span style={{ width: `${total ? (answered / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

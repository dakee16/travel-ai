import type { PublicPlan } from "@iko/shared";

interface Props {
  plan: PublicPlan;
  votes: number;
  leading: boolean;
  mine: boolean;
  canVote: boolean;
  busy: boolean;
  onVote: () => void;
  /** This is the plan the organizer locked in. */
  chosen: boolean;
  /** The organizer can lock this plan in. */
  canChoose: boolean;
  onChoose: () => void;
}

export function PlanCard({ plan, votes, leading, mine, canVote, busy, onVote, chosen, canChoose, onChoose }: Props) {
  const f = plan.facts;
  const flightLinks = Object.entries(plan.links.flights).filter((e): e is [string, string] => Boolean(e[1]));
  const voteText = votes === 0 ? "No votes yet" : `${votes} vote${votes === 1 ? "" : "s"}${leading ? ", leading" : ""}`;

  return (
    <article
      className={`ticket plan stack${mine ? " mine" : ""}${chosen ? " chosen" : ""}`}
      aria-label={`Plan ${f.letter}, ${f.roleText}`}
    >
      <header className="plan-head">
        <span className="plan-letter">
          <b>{f.letter}</b>
          <span>{f.roleText}</span>
        </span>
        {chosen ? (
          <span className="badge lead">Going with this</span>
        ) : (
          <span className={`badge${leading && votes > 0 ? " lead" : ""}`}>{voteText}</span>
        )}
      </header>

      <div className="plan-body">
        <div className="stack" style={{ gap: 2 }}>
          <h3>{f.stayName}</h3>
          {f.stayArea && !f.stayName.includes(f.stayArea) && <span className="muted small">{f.stayArea}</span>}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
            <span className="price">{f.perPerson}</span>
            <span className="muted small">each, flights and stay</span>
          </div>
          <span className="small muted">
            {f.perPersonRange ? `${f.perPersonRange} depending on home airport. ` : ""}
            {f.allInEstimate.charAt(0).toUpperCase() + f.allInEstimate.slice(1)} all in with food and activities.
          </span>
        </div>

        <ul className="facts">
          {f.flights.map((fl) => (
            <li key={fl.origin}>
              <b>{fl.origin}</b>
              {fl.travelers > 1 ? ` (${fl.travelers} people)` : ""}: leaves {fl.depart}, lands {fl.arrive}
              {fl.nonstop ? ", nonstop" : ""}, {fl.price}
            </li>
          ))}
          <li>{[`${f.nights} nights`, ...f.stayHighlights].join(", ")}</li>
        </ul>

        <p className="iko-note">
          <b>Why Iko picked it</b> {plan.why}
        </p>
        <p className="reason">
          <b>Trade-off:</b> {plan.tradeoff}
        </p>

        {(plan.links.stay || flightLinks.length > 0) && (
          <div className="row wrap small" style={{ gap: "6px 16px" }}>
            {plan.links.stay && (
              <a className="booking" href={plan.links.stay} target="_blank" rel="noopener noreferrer">
                See the stay
              </a>
            )}
            {flightLinks.map(([origin, url]) => (
              <a key={origin} className="booking" href={url} target="_blank" rel="noopener noreferrer">
                Flights from {origin}
              </a>
            ))}
          </div>
        )}

        {canVote &&
          (mine ? (
            <button className="btn secondary block" disabled style={{ opacity: 1 }}>
              ✓ You voted for Plan {f.letter}
            </button>
          ) : (
            <button className="btn primary block" onClick={onVote} disabled={busy}>
              Vote for Plan {f.letter}
            </button>
          ))}
        {canChoose && (
          <button className="btn secondary block" onClick={onChoose}>
            Go with Plan {f.letter}
          </button>
        )}
      </div>
    </article>
  );
}

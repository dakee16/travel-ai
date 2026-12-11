import Link from "next/link";
import { StartTripForm } from "@/components/StartTripForm";

const steps = [
  { color: "var(--coral)", title: "Drop one link in the group chat", body: "Friends open it on their phone. No app, no sign-up." },
  { color: "var(--gold)", title: "Everyone answers privately", body: "Dates that work, a budget only Tragent sees, home airport, must-haves." },
  { color: "var(--violet)", title: "Get 3 plans that fit the group", body: "Best value, best fit and a splurge, each with why it works and what you give up." },
  { color: "var(--teal)", title: "Vote, then book", body: "The group picks one. Links take each person to book their part." },
];

export default function Home() {
  return (
    <main className="page wide">
      <header className="topbar">
        <Link href="/" className="logo">
          <span className="logo-dot" /> tragent
        </Link>
      </header>
      <div className="landing">
        <section className="stack" style={{ gap: 22 }}>
          <span className="eyebrow">Group trips, minus the group-chat chaos</span>
          <h1 className="hero">Everyone answers privately. You get 3 plans that actually fit.</h1>
          <p className="muted" style={{ fontSize: 17, maxWidth: 520 }}>
            Tragent collects dates, budgets and airports from the whole group, then comes back with flights and a place to stay for
            everyone, with the trade-offs spelled out.
          </p>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s.title}>
                <span className="step-num" style={{ background: s.color }}>
                  {i + 1}
                </span>
                <div>
                  <h3>{s.title}</h3>
                  <p className="muted small">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <StartTripForm />
      </div>
    </main>
  );
}

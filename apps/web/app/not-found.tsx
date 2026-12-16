import Link from "next/link";
import { Go } from "@/components/brand";

export const metadata = { title: "This line doesn’t go anywhere | Iko" };

export default function NotFound() {
  return (
    <main className="lost">
      <div className="frame">
        <svg viewBox="0 0 520 120" aria-hidden="true">
          <path pathLength={1} d="M10 60h170c40 0 60-40 100-40h60" style={{ stroke: "var(--line-1)" }} />
          <path pathLength={1} className="stray" d="M350 20h160" style={{ stroke: "var(--edge)" }} />
          <circle cx="340" cy="20" r="11" style={{ fill: "var(--bg)", stroke: "var(--ink)", strokeWidth: 6 }} />
        </svg>
        <h1>This line doesn’t go anywhere.</h1>
        <p>The page you’re after isn’t here. If it was a trip link, ask whoever sent it to share it again.</p>
        <Link className="btn primary big" href="/">
          <Go /> Back to Iko
        </Link>
      </div>
    </main>
  );
}

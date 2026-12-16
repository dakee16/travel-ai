"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  Bookmark,
  BriefcaseBusiness,
  ChevronRight,
  Compass,
  MapPin,
  Monitor,
  Settings,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api, type PublicTrip } from "@/lib/api";
import { cover, features, HOME_AIRPORTS } from "@/lib/destinations";
import { defaults, savePreferences, usePreferences } from "@/lib/preferences";
import { Modal } from "./Modal";
import { Go, Logo } from "./brand";

export { Logo };

const links = [
  ["how", "How it works"],
  ["whatsapp", "WhatsApp"],
  ["rules", "House rules"],
] as const;
export function Header() {
  const home = usePathname() === "/";
  const [panel, setPanel] = useState<"trips" | "settings" | null>(null);
  const [menu, setMenu] = useState(false);
  const [section, setSection] = useState("");
  const [hover, setHover] = useState("");
  const { reduced } = usePreferences();
  const bar = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const shown = useRef(-1);
  useEffect(() => {
    document.documentElement.classList.toggle("menu-open", menu);
    if (!menu) return;
    function dismiss(e: Event) {
      if (e.target instanceof Element && !e.target.closest(".site-header, .menu-sheet")) setMenu(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.documentElement.classList.remove("menu-open");
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce", reduced);
  }, [reduced]);
  // The bar tightens into a pill once you scroll, steps aside on the way down and comes back on the way up.
  useEffect(() => {
    setPanel(null);
    setMenu(false);
    let last = window.scrollY;
    let frame = 0;
    function update() {
      frame = 0;
      const el = bar.current;
      if (!el) return;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      el.classList.toggle("scrolled", y > 34);
      if (Math.abs(y - last) > 5) {
        el.classList.toggle("hide", y > last && y > window.innerHeight * 0.8 && !el.contains(document.activeElement));
        last = y;
      }
      const read = max > 0 ? Math.min(1, y / max) : 0;
      if (line.current && Math.abs(read - shown.current) > 0.001) {
        shown.current = read;
        line.current.style.transform = `scaleX(${read.toFixed(4)})`;
      }
      if (home) {
        const visible = links.filter(
          ([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < innerHeight * 0.48,
        );
        setSection(visible.at(-1)?.[0] ?? "");
      } else setSection("");
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [home]);
  // One station dot slides under the nav: to the link you're pointing at, else the section you're reading.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const at = el.querySelector<HTMLElement>(`[data-id="${hover || section}"]`);
    el.style.setProperty("--dot-on", at ? "1" : "0");
    if (at) el.style.setProperty("--dot-x", at.offsetLeft + at.offsetWidth / 2 + "px");
  }, [hover, section]);
  return (
    <>
      <header ref={bar} className={"site-header" + (home ? " over" : "")}>
        <div className="frame">
          <span className="read-line" ref={line} aria-hidden="true" />
          <Logo />
          <nav aria-label="Main" ref={nav} onPointerLeave={() => setHover("")}>
            {links.map(([id, title]) => (
              <Link
                key={id}
                href={"/#" + id}
                data-id={id}
                aria-current={home && section === id ? "location" : undefined}
                onPointerEnter={() => setHover(id)}
                onFocus={() => setHover(id)}
                onBlur={() => setHover("")}
              >
                {title}
              </Link>
            ))}
          </nav>
          <div className="row">
            <button
              className="trips-btn"
              onClick={() => {
                setMenu(false);
                setPanel("trips");
              }}
            >
              <BriefcaseBusiness size={17} /> My trips
            </button>
            {home && (
              <a className="btn primary small header-cta" href="#plan" data-magnetic>
                <Go /> Start a trip
              </a>
            )}
            <button
              aria-label="Settings"
              title="Settings"
              className="round"
              onClick={() => {
                setMenu(false);
                setPanel("settings");
              }}
            >
              <Settings size={19} />
            </button>
            <button
              className={"round mobile-menu" + (menu ? " open" : "")}
              aria-label="Navigation"
              aria-expanded={menu}
              aria-controls="menu-sheet"
              onClick={() => setMenu(!menu)}
            >
              <span className="burger" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <div id="menu-sheet" className={"menu-sheet" + (menu ? " open" : "")} inert={!menu}>
        <nav aria-label="Menu">
          {links.map(([id, title], i) => (
            <Link key={id} href={"/#" + id} onClick={() => setMenu(false)} style={{ "--i": i } as CSSProperties}>
              <span>{title}</span>
            </Link>
          ))}
          <Link href="/#plan" className="menu-cta" onClick={() => setMenu(false)} style={{ "--i": links.length } as CSSProperties}>
            <span>
              <Go /> Start a trip
            </span>
          </Link>
        </nav>
        <p className="menu-foot">
          <span lang="ja">行こう</span> means “let’s go.”
        </p>
      </div>
      {panel === "settings" && <SettingsPanel close={() => setPanel(null)} />}
      {panel === "trips" && <Trips close={() => setPanel(null)} />}
    </>
  );
}

function Trips({ close }: { close: () => void }) {
  const { favorites } = usePreferences();
  const [trips, setTrips] = useState<{ code: string; trip?: PublicTrip }[] | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    try {
      const codes = [
        ...new Set(Object.keys(localStorage).flatMap((key) => key.match(/^(?:iko|tragent):trip:([\w-]+)$/)?.[1] ?? [])),
      ];
      Promise.all(codes.map(async (code) => ({ code, trip: await api.getTrip(code).catch(() => undefined) }))).then(
        (list) => {
          if (active) setTrips(list);
        },
      );
    } catch {
      setTrips([]);
    }
    return () => {
      active = false;
    };
  }, []);
  return (
    <Modal title="My trips" onClose={close}>
      <div className="modal-body stack">
        <div className="tabs glass">
          <button className="tab" aria-pressed={!saved} onClick={() => setSaved(false)}>
            Trips
          </button>
          <button className="tab" aria-pressed={saved} onClick={() => setSaved(true)}>
            Saved ({favorites.length})
          </button>
        </div>
        {saved ? (
          favorites.length ? (
            features
              .filter((f) => favorites.includes(f.name))
              .map((f) => (
                <Link
                  key={f.name}
                  className="trip-link"
                  onClick={close}
                  href={"/?place=" + encodeURIComponent(f.name) + "#plan"}
                >
                  <span className="mini" style={{ backgroundImage: "url(" + cover(f.name) + ")" }} />
                  <strong>{f.name}</strong>
                  <ArrowUpRight size={18} />
                </Link>
              ))
          ) : (
            <div className="empty">
              <Bookmark />
              <h3>No saved places yet</h3>
              <p>Use the bookmark on a destination to save it here.</p>
            </div>
          )
        ) : !trips ? (
          <span className="spinner" />
        ) : trips.length ? (
          trips.map(({ code, trip }) => (
            <Link key={code} className="trip-link" href={"/t/" + code} onClick={close}>
              <span
                className="mini"
                style={{
                  backgroundImage:
                    trip && cover(trip.destination.name) ? "url(" + cover(trip.destination.name) + ")" : undefined,
                }}
              >
                {(!trip || !cover(trip.destination.name)) && <MapPin size={18} />}
              </span>
              <span>
                <strong>{trip?.title ?? code}</strong>
                <small>{trip?.destination.name ?? "Open trip link"}</small>
              </span>
              <ChevronRight size={18} />
            </Link>
          ))
        ) : (
          <div className="empty">
            <Compass />
            <h3>Your next trip starts here</h3>
            <p>Trips you create or join on this browser will appear here.</p>
          </div>
        )}
        <Link className="btn primary" onClick={close} href={saved ? "/#explore" : "/#plan"}>
          {saved ? "Explore destinations" : "Plan a trip"}
        </Link>
      </div>
    </Modal>
  );
}

const categories = [
  { label: "Profile", Icon: UserRound },
  { label: "Appearance", Icon: SlidersHorizontal },
  { label: "Local data", Icon: Monitor },
];
function SettingsPanel({ close }: { close: () => void }) {
  const prefs = usePreferences();
  const [draft, setDraft] = useState(prefs);
  const [section, setSection] = useState(0);
  const [error, setError] = useState("");
  const [reset, setReset] = useState(false);
  function apply(clear = false) {
    if (!clear && draft.airport && !/^[A-Z]{3}$/.test(draft.airport)) {
      setSection(0);
      setError("Enter a three-letter airport code or leave it blank.");
      return;
    }
    if (savePreferences(clear ? defaults : { name: draft.name.trim(), airport: draft.airport, reduced: draft.reduced }))
      close();
    else setError("Enable browser storage to save your preferences.");
  }
  return (
    <Modal title="Settings" wide onClose={close}>
      <div className="settings-layout">
        <aside>
          {categories.map(({ Icon, label }, i) => (
            <button
              key={label}
              aria-pressed={i === section}
              onClick={() => {
                setSection(i);
                setError("");
                setReset(false);
              }}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </aside>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <h3>{categories[section]?.label}</h3>
          {section === 0 ? (
            <>
              <p className="muted">Fill in new trips faster. You can change these details for each trip.</p>
              <label className="field">
                <span className="field-label">Display name</span>
                <input
                  className="input"
                  placeholder="Your first name"
                  value={draft.name}
                  maxLength={60}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Home airport</span>
                <input
                  className="input code"
                  placeholder="JFK"
                  maxLength={3}
                  list="suggestions"
                  value={draft.airport}
                  onChange={(e) => setDraft({ ...draft, airport: e.target.value.toUpperCase() })}
                />
              </label>
              <datalist id="suggestions">
                {HOME_AIRPORTS.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.city}
                  </option>
                ))}
              </datalist>
            </>
          ) : section === 1 ? (
            <>
              <div className="row spread">
                <span>Theme</span>
                <span className="badge">Dark</span>
              </div>
              <div className="divider" />
              <div className="row spread">
                <span>Reduce motion</span>
                <button
                  type="button"
                  className="switch"
                  role="switch"
                  aria-label="Reduce motion"
                  aria-checked={draft.reduced}
                  onClick={() => setDraft({ ...draft, reduced: !draft.reduced })}
                />
              </div>
              <p className="muted">
                Skip transitions and scroll effects. Iko also follows your device’s reduced motion setting.
              </p>
            </>
          ) : (
            <>
              <p className="muted">Your profile, saved destinations and trip access are stored in this browser.</p>
              <p>Resetting clears your preferences and saved destinations. You’ll keep access to your trips.</p>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => (reset ? apply(true) : setReset(true))}
              >
                {reset ? "Confirm reset" : "Reset preferences"}
              </button>
            </>
          )}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <div className="row settings-actions">
            <button type="button" className="btn secondary small" onClick={close}>
              Cancel
            </button>
            <button className="btn primary small">Save changes</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

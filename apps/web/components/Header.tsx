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
  Menu,
  Monitor,
  Settings,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, type PublicTrip } from "@/lib/api";
import { cover, features, HOME_AIRPORTS } from "@/lib/destinations";
import { defaults, savePreferences, usePreferences } from "@/lib/preferences";
import { Modal } from "./Modal";

export function Logo() {
  return (
    <Link className="logo" aria-label="Iko home" href="/">
      <svg width="36" height="36" viewBox="0 0 48 48" aria-hidden="true">
        <path
          d="M4 18 44 5 31 43 21 28 37 12 17 25Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M17 29V39L23 34Z" fill="currentColor" />
      </svg>
      iko
    </Link>
  );
}

const links = [
  ["plan", "Plan a trip"],
  ["explore", "Explore"],
  ["how", "How it works"],
] as const;
export function Header() {
  const home = usePathname() === "/";
  const [panel, setPanel] = useState<"trips" | "settings" | null>(null);
  const [menu, setMenu] = useState(false);
  const [section, setSection] = useState("plan");
  const { reduced } = usePreferences();
  useEffect(() => {
    if (!menu) return;
    function dismiss(e: Event) {
      if (e.target instanceof Element && !e.target.closest(".site-header")) setMenu(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [menu]);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce", reduced);
  }, [reduced]);
  useEffect(() => {
    setPanel(null);
    setMenu(false);
    if (!home) return;
    function update() {
      const visible = links.filter(
        ([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < innerHeight * 0.48,
      );
      setSection(visible.at(-1)?.[0] ?? "plan");
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [home]);
  return (
    <>
      <header
        className={"site-header" + (home ? " over" : "")}
        onKeyDown={(e) => {
          if (e.key === "Escape") setMenu(false);
        }}
      >
        <div className="frame">
          <Logo />
          <nav aria-label="Main" className={menu ? "open" : ""}>
            {links.map(([id, title]) => (
              <Link
                key={id}
                href={"/#" + id}
                aria-current={home && section === id ? "location" : undefined}
                onClick={() => setMenu(false)}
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
              className="round mobile-menu"
              aria-label="Navigation"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>
      </header>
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

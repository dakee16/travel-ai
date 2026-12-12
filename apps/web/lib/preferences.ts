"use client";

import { useSyncExternalStore } from "react";

export interface Preferences {
  name: string;
  airport: string;
  reduced: boolean;
  favorites: string[];
}
export const defaults: Preferences = { name: "", airport: "", reduced: false, favorites: [] };
const key = "iko:preferences";
const event = "iko-preferences";

function snapshot() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parse(raw: string | null): Preferences {
  if (!raw) return defaults;
  try {
    const p = JSON.parse(raw);
    return {
      name: typeof p.name === "string" ? p.name : "",
      airport: typeof p.airport === "string" ? p.airport : "",
      reduced: p.reduced === true,
      favorites: Array.isArray(p.favorites) ? p.favorites.filter((v: unknown) => typeof v === "string") : [],
    };
  } catch {
    return defaults;
  }
}

function watch(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(event, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(event, callback);
  };
}

export function usePreferences() {
  return parse(useSyncExternalStore(watch, snapshot, () => null));
}

export function savePreferences(patch: Partial<Preferences>) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...parse(snapshot()), ...patch }));
    window.dispatchEvent(new Event(event));
    return true;
  } catch {
    return false;
  }
}

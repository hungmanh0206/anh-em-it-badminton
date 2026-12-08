"use client";

import { useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";

// Trang chủ › Điểm tin's data (/api/news), shared by its cards (WeekCard, MonthRace, ClubNews). The last reply is kept
// on the device, so the tab shows at once, even right after the app opens; the page asks for a fresh copy when the
// app starts and whenever the club's results move (refreshNews in app/page.tsx), whether or not the tab is open.

export type NewsPayload = {
  week: unknown;
  news: unknown;
  race: unknown;
  raceNote: string | null;
  storedAt?: number;
};

const CACHE_KEY = "aemit-news-v1";
// A copy older than this is not shown (the week and the race would be too far off); a fresh one is on its way anyway.
const CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const readCache = (): NewsPayload | null => {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NewsPayload;
    return parsed.storedAt && Date.now() - parsed.storedAt < CACHE_MAX_AGE_MS ? parsed : null;
  } catch {
    return null;
  }
};

let current: NewsPayload | null | undefined;
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let again = false;

const snapshot = () => {
  if (current === undefined) current = readCache();
  return current;
};

function publish(next: NewsPayload) {
  current = next;
  try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked: memory only */ }
  listeners.forEach((listener) => listener());
}

/** Fetches a fresh copy; a call while one is on its way asks for one more after it (the results moved meanwhile). */
export function refreshNews(): Promise<void> {
  if (!supabase) return Promise.resolve();
  if (inFlight) { again = true; return inFlight; }
  const client = supabase;
  inFlight = (async () => {
    try {
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) return;
      const response = await fetch("/api/news", { headers: { Authorization: `Bearer ${session.access_token}` }, cache: "no-store" }).catch(() => null);
      const result = await response?.json().catch(() => null) as (NewsPayload & { ok?: boolean }) | null;
      if (response?.ok && result) publish({ week: result.week, news: result.news, race: result.race, raceNote: result.raceNote ?? null, storedAt: Date.now() });
    } finally {
      inFlight = null;
      if (again) { again = false; void refreshNews(); }
    }
  })();
  return inFlight;
}

/** The latest Điểm tin data (from the device first, then live), or null before the first copy arrives. */
export function useNews() {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot,
    () => null,
  );
}

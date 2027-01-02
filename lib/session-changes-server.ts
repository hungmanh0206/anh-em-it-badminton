import type { SupabaseClient } from "@supabase/supabase-js";
import { setSessionChanges, type SessionChange } from "@/lib/session-dates";

export type SessionChangeRow = {
  original_date: string;
  kind: "moved" | "cancelled";
  session_date: string | null;
  session_time: string | null;
  changed_on: string;
};

export const sessionChangeFromRow = (row: SessionChangeRow): SessionChange => ({
  originalDate: row.original_date,
  kind: row.kind,
  sessionDate: row.session_date,
  sessionTime: row.session_time,
  changedOn: row.changed_on,
});

const CACHE_MS = 15_000;
let loadedAt = 0;
let pending: Promise<void> | null = null;

/** Fills the session-date registry with the moved / cancelled sessions. Read at most every few seconds per server
 *  instance; a change made here refreshes it at once (force). Before migration 030 there are none to read. */
export function loadSessionChanges(admin: SupabaseClient, force = false) {
  if (!force && Date.now() - loadedAt < CACHE_MS) return Promise.resolve();
  if (!force && pending) return pending;
  const run = (async () => {
    const { data, error } = await admin.from("session_changes").select("original_date, kind, session_date, session_time, changed_on").order("original_date");
    if (error) {
      if (!/session_changes|does not exist|schema cache/i.test(error.message ?? "")) console.error("Session changes: read failed", error);
      return;
    }
    setSessionChanges(((data || []) as SessionChangeRow[]).map(sessionChangeFromRow));
    loadedAt = Date.now();
  })().finally(() => { if (pending === run) pending = null; });
  pending = run;
  return run;
}

/**
 * Asked right before a session row is created: the day it is really played, read from the table itself (not the
 * registry, which may have failed to load on this server), or null when the week is cancelled. So a moved session is
 * never created a second time on its old Saturday.
 */
export async function playedDayBeforeCreating(admin: SupabaseClient, date: string): Promise<string | null> {
  const { data, error } = await admin.from("session_changes").select("kind, session_date").eq("original_date", date).maybeSingle();
  if (error) {
    if (/session_changes|does not exist|schema cache/i.test(error.message ?? "")) return date;
    throw error;
  }
  const row = data as { kind: string; session_date: string | null } | null;
  if (!row) return date;
  // The registry missed it: fill it again for the rest of this request.
  await loadSessionChanges(admin, true);
  return row.kind === "cancelled" ? null : row.session_date || date;
}

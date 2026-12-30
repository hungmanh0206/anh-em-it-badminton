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

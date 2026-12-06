// Every AI comment that follows the club's results, brought up to date right after a score is saved or taken back
// (app/api/match-result, in `after()`), so nobody has to open a screen for it to catch up. Each text is written only when
// its own facts changed (the ensure* functions compare a fingerprint), and everyone sees it at once through realtime.
// The nightly cron (app/api/session-recap/cron) still sweeps up whatever a busy AI left behind. Server only.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { isMissingNotesTable } from "@/lib/ai-notes";
import { badgeBoard } from "@/lib/badges-server";
import { clubNews, ensureBadgeNote } from "@/lib/club-news-server";
import { matchInsight } from "@/lib/match-insight";
import { ensureMemberRecap } from "@/lib/member-recap";
import { ensureMonthRecap } from "@/lib/month-recap";
import { ensureRaceNote, monthRace } from "@/lib/month-race-server";
import { ensureSessionRecap } from "@/lib/session-recap";

// Scores often come in a few at a time: each save waits this long, and only the latest one of a session goes on.
const SETTLE_MS = 15_000;
const tokenKey = (sessionId: string) => `refresh:${sessionId}`;

type Change = {
  sessionId: string;
  /** The match just saved (its two teams, by member id), for the words after it; absent when a score was taken back. */
  match?: { matchNo: number; teamA: string[]; teamB: string[] };
};

/** Marks this save as the latest of its session; false when the notes table is missing (then no waiting). */
async function claim(admin: SupabaseClient, sessionId: string, token: string) {
  const { error } = await admin.from("ai_notes").upsert({ key: tokenKey(sessionId), content: "", source_hash: token, model: null, generated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error && !isMissingNotesTable(error)) throw error;
  return !error;
}

async function stillLatest(admin: SupabaseClient, sessionId: string, token: string) {
  const { data, error } = await admin.from("ai_notes").select("source_hash").eq("key", tokenKey(sessionId)).maybeSingle();
  if (error) return true;
  return (data as { source_hash: string } | null)?.source_hash === token;
}

export async function refreshAiAfterScores(admin: SupabaseClient, change: Change) {
  if (!aiEnabled()) return;
  const { sessionId, match } = change;
  const step = async (name: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      // Every model is busy: stop here, the nightly cron (or the next save) finishes the rest.
      if (error instanceof AiBusyError) throw error;
      console.error(`ai refresh: ${name} failed`, error);
    }
  };

  try {
    const { data: session, error } = await admin.from("play_sessions").select("session_date").eq("id", sessionId).maybeSingle();
    if (error) throw error;
    if (!session) return;
    const month = `${String((session as { session_date: string }).session_date).slice(0, 7)}-01`;

    // 1. The words after the match just saved: the people who played it are looking at it now.
    if (match) {
      await step("match result", async () => {
        const { data: profiles, error: profileError } = await admin.from("profiles").select("id, username").in("id", [...match.teamA, ...match.teamB]);
        if (profileError) throw profileError;
        const username = new Map(((profiles || []) as { id: string; username: string }[]).map((p) => [p.id, p.username]));
        const a = match.teamA.map((id) => username.get(id)), b = match.teamB.map((id) => username.get(id));
        if ([...a, ...b].some((u) => !u)) return;
        await matchInsight(admin, { sessionId, a: a as [string, string], b: b as [string, string], matchNo: match.matchNo }, { mode: "result" });
      });
    }

    // Wait for the scores entered alongside this one, then go on only if no later save took over.
    const token = randomUUID();
    if (await claim(admin, sessionId, token)) {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      if (!(await stillLatest(admin, sessionId, token))) return;
    }

    // 2. The session's review (once every match has a score), 3. the month's summary so far, 4. each player's form,
    // 5. the title race, 6. the badge lines, 7. the badges that changed hands on Điểm tin.
    await step("session review", () => ensureSessionRecap(admin, sessionId));
    await step("month summary", () => ensureMonthRecap(admin, month));
    const { data: players, error: playersError } = await admin.from("matches").select("team_a, team_b").eq("session_id", sessionId);
    if (playersError) throw playersError;
    const memberIds = [...new Set(((players || []) as { team_a: string[] | null; team_b: string[] | null }[]).flatMap((m) => [...(m.team_a || []), ...(m.team_b || [])]))];
    for (const memberId of memberIds) await step(`member ${memberId}`, () => ensureMemberRecap(admin, memberId));
    await step("title race", async () => {
      const race = await monthRace(admin);
      if (race) await ensureRaceNote(admin, race);
    });
    await step("badge lines", () => badgeBoard(admin, { withNotes: true }));
    await step("badge changes", async () => ensureBadgeNote(admin, await clubNews(admin)));
  } catch (error) {
    if (error instanceof AiBusyError) console.warn("ai refresh: every model busy, the nightly run will finish it");
    else console.error("ai refresh failed", error);
  }
}

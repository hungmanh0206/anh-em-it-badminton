import { restyleStoredTexts } from "@/lib/ai-restyle";
import { badgeBoard } from "@/lib/badges-server";
import { ensureMemberRecap } from "@/lib/member-recap";
import { ensureMonthRecap, recentClosedMonths } from "@/lib/month-recap";
import { ensureRaceNote, monthRace } from "@/lib/month-race-server";
import { ensureSessionRecap, isMissingRecapTable, recapEnabled, RecapBusyError } from "@/lib/session-recap";
import { loadSessionChanges } from "@/lib/session-changes-server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
// The nightly run brings every AI text up to date, one model call at a time.
export const maxDuration = 300;

// How far back the daily run looks for session reviews. Older sessions only get one when someone presses "Đánh giá".
const LOOKBACK_DAYS = 21;
// Stop starting new work after this long, so the last AI call (with its fallbacks) still fits in maxDuration.
const TIME_BUDGET_MS = 220_000;

// GET /api/session-recap/cron — Vercel Cron, once a day at about 03:00 VN (vercel.json), with
// `Authorization: Bearer <CRON_SECRET>`. After a session's results are in, it brings every AI text up to date:
//   1. session reviews (missing, or scores changed)      2. month summaries (this month's running one, closed ones)
//   3. each member's form comment (their results moved)    4. the badge lines (holders changed)
//   5. the title race comment (the race moved)
// Before those, texts still in the old voice are rewritten in plain words (lib/ai-restyle.ts).
// Each step only calls the AI when its source changed; texts someone removed on purpose stay removed.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!recapEnabled()) return Response.json({ ok: true, skipped: "no AI key" });

  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > TIME_BUDGET_MS;
  const admin = createSupabaseAdmin();
  await loadSessionChanges(admin);
  const done: string[] = [];
  const failed: string[] = [];
  const busy = () => Response.json({ ok: true, written: done, failed, stopped: "busy" });
  // A freshly written text carries its model; an up-to-date stored one comes back without it.
  const wrote = (row: unknown) => Boolean(row && typeof row === "object" && "model" in row);

  // 0. Texts still in the old voice (IT jokes) rewritten in plain words; a few a night until none is left.
  try {
    const restyled = await restyleStoredTexts(admin, { budgetMs: 170_000 });
    if (restyled.done) done.push(`restyled ${restyled.done}${restyled.left ? `, ${restyled.left} left` : ""}`);
    if (restyled.failed) failed.push(`restyle ${restyled.failed}`);
  } catch (error) {
    console.error("cron: restyle failed", error);
  }

  // 1. Session reviews, sessions without one first.
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [{ data: sessions, error: sessionError }, { data: recaps, error: recapError }] = await Promise.all([
    admin.from("play_sessions").select("id, session_date").eq("status", "completed").gte("session_date", since).order("session_date", { ascending: false }),
    admin.from("session_recaps").select("session_id"),
  ]);
  if (sessionError) return Response.json({ error: sessionError.message }, { status: 500 });
  if (recapError && !isMissingRecapTable(recapError)) return Response.json({ error: recapError.message }, { status: 500 });
  const reviewed = new Set((recaps || []).map((row) => row.session_id));
  const queue = recapError ? [] : [...(sessions || [])].sort((a, b) => Number(reviewed.has(a.id)) - Number(reviewed.has(b.id)));
  for (const session of queue) {
    if (outOfTime()) return Response.json({ ok: true, written: done, failed, stopped: "time" });
    try {
      if (wrote(await ensureSessionRecap(admin, session.id))) done.push(`session ${session.session_date}`);
    } catch (error) {
      if (error instanceof RecapBusyError) return busy();
      failed.push(`session ${session.session_date}`);
      console.error("cron: session review failed", session.session_date, error);
    }
  }

  // 2. Closed months' summaries.
  try {
    // The month in progress too: its running summary follows the week's results.
    const currentMonth = `${new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7)}-01`;
    for (const month of [...new Set([currentMonth, ...(await recentClosedMonths(admin))])]) {
      if (outOfTime()) return Response.json({ ok: true, written: done, failed, stopped: "time" });
      if (wrote(await ensureMonthRecap(admin, month))) done.push(`month ${month}`);
    }
  } catch (error) {
    if (error instanceof RecapBusyError) return busy();
    failed.push("months");
    console.error("cron: month summary failed", error);
  }

  // 3. Every active member's form comment (rewritten only when their results or ELO moved).
  const { data: members } = await admin.from("profiles").select("id, full_name").eq("is_active", true);
  for (const member of (members || []) as { id: string; full_name: string }[]) {
    if (outOfTime()) return Response.json({ ok: true, written: done, failed, stopped: "time" });
    try {
      if (wrote(await ensureMemberRecap(admin, member.id))) done.push(`member ${member.full_name}`);
    } catch (error) {
      if (error instanceof RecapBusyError) return busy();
      failed.push(`member ${member.full_name}`);
      console.error("cron: member comment failed", member.full_name, error);
    }
  }

  // 4. The badge lines (badgeBoard writes them for badges whose holders changed).
  if (!outOfTime()) {
    try {
      await badgeBoard(admin, { withNotes: true });
      done.push("badges");
    } catch (error) {
      failed.push("badges");
      console.error("cron: badge lines failed", error);
    }
  }

  // 5. The title race comment of the month in progress.
  if (!outOfTime()) {
    try {
      const race = await monthRace(admin);
      if (race && wrote(await ensureRaceNote(admin, race))) done.push("race");
    } catch (error) {
      if (error instanceof RecapBusyError) return busy();
      failed.push("race");
      console.error("cron: race comment failed", error);
    }
  }
  return Response.json({ ok: true, written: done, failed });
}

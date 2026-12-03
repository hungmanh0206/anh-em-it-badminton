import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { ensureMonthRecap, recentClosedMonths } from "@/lib/month-recap";
import { ensureSessionRecap, isMissingRecapTable, recapEnabled, RecapBusyError } from "@/lib/session-recap";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// How far back the daily run looks: recent sessions whose review failed (every AI busy) or went out of date.
// Older sessions only get one when an Admin presses "Đánh giá".
const LOOKBACK_DAYS = 21;
// Stop starting new reviews after this long, so the last one still fits in maxDuration.
const TIME_BUDGET_MS = 5_000;

// GET /api/session-recap/cron — Vercel Cron, once a day (vercel.json). Vercel sends `Authorization: Bearer <CRON_SECRET>`.
// Writes the session reviews and month summaries that are missing or out of date (every AI was busy at the time).
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!recapEnabled()) return Response.json({ ok: true, skipped: "no AI key" });

  const startedAt = Date.now();
  const admin = createSupabaseAdmin();
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [{ data: sessions, error: sessionError }, { data: recaps, error: recapError }] = await Promise.all([
    admin.from("play_sessions").select("id, session_date").eq("status", "completed").gte("session_date", since).order("session_date", { ascending: false }),
    admin.from("session_recaps").select("session_id"),
  ]);
  if (sessionError) return Response.json({ error: sessionError.message }, { status: 500 });
  if (recapError) return isMissingRecapTable(recapError) ? Response.json({ ok: true, skipped: "migration 017 not run" }) : Response.json({ error: recapError.message }, { status: 500 });

  // Sessions without a review first; ensureSessionRecap also rewrites one whose scores changed, and does nothing for the rest.
  const reviewed = new Set((recaps || []).map((row) => row.session_id));
  const queue = [...(sessions || [])].sort((a, b) => Number(reviewed.has(a.id)) - Number(reviewed.has(b.id)));
  const done: string[] = [];
  for (const session of queue) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) break;
    try {
      // A freshly written review carries its model; an up-to-date stored one comes back without it.
      const recap = await ensureSessionRecap(admin, session.id);
      if (recap && "model" in recap) done.push(session.session_date);
    } catch (error) {
      // Every AI busy again: stop here, tomorrow's run picks the rest up.
      if (error instanceof RecapBusyError) return Response.json({ ok: true, written: done, stopped: "busy" });
      console.error("session recap cron failed for", session.session_date, error);
    }
  }
  // Then the last closed months' summaries (removed ones stay removed: their empty row is up to date).
  try {
    for (const month of await recentClosedMonths(admin)) {
      if (Date.now() - startedAt > TIME_BUDGET_MS) break;
      const recap = await ensureMonthRecap(admin, month);
      if (recap && "model" in recap) done.push(month);
    }
  } catch (error) {
    if (error instanceof RecapBusyError) return Response.json({ ok: true, written: done, stopped: "busy" });
    console.error("month recap cron failed", error);
  }
  return Response.json({ ok: true, written: done });
}

import { after } from "next/server";
import { restyleStoredTexts } from "@/lib/ai-restyle";
import { aiEnabled } from "@/lib/ai-writer";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { loadSessionChanges } from "@/lib/session-changes-server";
import { cancelUnplayedSessions } from "@/lib/session-change-server";
import { dailyReminder } from "@/lib/zalo-announce";

export const dynamic = "force-dynamic";
// Room for the old-voice rewrite that follows the reminder (lib/ai-restyle.ts).
export const maxDuration = 300;

// GET /api/zalo/reminder — Vercel Cron, every morning at about 9:00 VN (vercel.json), with
// `Authorization: Bearer <CRON_SECRET>`: the bot reminds the club's Zalo group of what the session is waiting for
// (lib/zalo-announce.ts dailyReminder). First, a session whose day passed with too few coming and nothing played is
// marked cancelled (lib/session-change-server.ts cancelUnplayedSessions), so the reminder already looks past it.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const admin = createSupabaseAdmin();
    await loadSessionChanges(admin);
    const cancelled = await cancelUnplayedSessions(admin).catch((error) => { console.error("Unplayed sessions not checked", error); return []; });
    const posted = await dailyReminder(admin);
    // Then, after the reply, more stored texts still in the old voice rewritten in plain words (the nightly run does too).
    if (aiEnabled()) after(() => restyleStoredTexts(admin, { budgetMs: 240_000 }).then((r) => console.log("restyle", r)).catch((error) => console.error("restyle failed", error)));
    return Response.json({ ok: true, cancelled, posted });
  } catch (error) {
    console.error("Zalo reminder failed", error);
    return Response.json({ error: "Zalo reminder failed" }, { status: 500 });
  }
}

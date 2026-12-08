import { after } from "next/server";
import { aiEnabled } from "@/lib/ai-writer";
import { clubNews, ensureBadgeNote } from "@/lib/club-news-server";
import { ensureRaceNote, monthRace, storedRaceNote } from "@/lib/month-race-server";
import { jsonError, requireUser } from "@/lib/supabase-admin";
import { weekHighlights } from "@/lib/week-highlights";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/news — any signed-in member: everything on Trang chủ › Điểm tin in one reply (the week, the title race and
// its comment, the Level 1 race, badges that changed hands, milestones), built from one read of the club's data.
// AI texts still missing are written after the reply; everyone then sees them through realtime.
export async function GET(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const [week, news, race] = await Promise.all([weekHighlights(admin), clubNews(admin), monthRace(admin)]);
    const raceNote = race ? await storedRaceNote(admin, race.month) : null;
    if (aiEnabled()) {
      after(async () => {
        if (race) await ensureRaceNote(admin, race).catch((error) => console.error("race note failed", error));
        if (news.badges.changes.length && !news.badges.note) await ensureBadgeNote(admin, news).catch((error) => console.error("badge change note failed", error));
      });
    }
    return Response.json({ ok: true, week, news, race, raceNote });
  } catch (error) {
    return jsonError(error);
  }
}

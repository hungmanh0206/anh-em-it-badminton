import { after } from "next/server";
import { aiEnabled } from "@/lib/ai-writer";
import { clubNews, ensureBadgeNote } from "@/lib/club-news-server";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/club-news — any signed-in member: Trang chủ › Điểm tin (the Level 1 race, milestones, badges that changed
// hands, the latest session in numbers, anniversaries). The AI line on the badge changes is written after the reply
// when there is none yet; everyone then sees it through realtime.
export async function GET(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const news = await clubNews(admin);
    if (aiEnabled() && news.badges.changes.length && !news.badges.note) {
      after(() => ensureBadgeNote(admin, news).catch((error) => console.error("badge change note failed", error)));
    }
    return Response.json({ ok: true, news });
  } catch (error) {
    return jsonError(error);
  }
}

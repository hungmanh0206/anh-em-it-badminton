// Trang chủ › Điểm tin (app/ui/club-news.tsx): the Level 1 race, milestones, badges that changed hands, the latest
// session in numbers and anniversaries, worked out by lib/club-news.js from one stats payload. The badge changes get a
// one-line AI comment (ai_notes "news-badges:<session date>"), written after the reply. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { anniversaries, badgeChanges, levelRace, milestones, sessionNumbers } from "@/lib/club-news";
import { monthSessionsLeft } from "@/lib/month-race-server";
import { loadStatsPayload } from "@/lib/stats-server";

const BADGE_NOTE_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT".
Viết đúng 1–2 câu ngắn về các danh hiệu vừa đổi chủ sau buổi đấu gần nhất: chúc mừng người vừa giành được, trêu nhẹ rồi động viên người vừa mất.
Tiếng Việt tự nhiên, không tiêu đề, không markdown, tối đa 1 emoji. Chỉ dùng tên, danh hiệu và con số có trong dữ liệu.
Chỉ trả về câu bình luận.`;

export const badgeNoteKey = (date: string) => `news-badges:${date}`;

export async function clubNews(admin: SupabaseClient) {
  const [data, left] = await Promise.all([loadStatsPayload(admin), monthSessionsLeft(admin)]);
  const badges = badgeChanges(data);
  let badgeNote = "";
  if (badges.date && badges.changes.length) {
    const { data: row, error } = await admin.from("ai_notes").select("content").eq("key", badgeNoteKey(badges.date)).maybeSingle();
    if (error && !isMissingNotesTable(error)) throw error;
    badgeNote = (row as { content: string } | null)?.content ?? "";
  }
  return {
    today: left.today,
    // Once the month is closed the levels for next month are set, so the race waits for the new month.
    level: left.closed ? null : levelRace(data.members, { sessionsLeft: left.sessionsLeft }),
    milestones: milestones(data),
    badges: { ...badges, note: badgeNote },
    numbers: sessionNumbers(data),
    anniversaries: anniversaries(data, left.today),
  };
}

type News = Awaited<ReturnType<typeof clubNews>>;

/** The AI line on the badge changes, written once per session (and again only if the changes themselves change). */
export async function ensureBadgeNote(admin: SupabaseClient, news: News) {
  const { date, changes } = news.badges;
  if (!date || !changes.length) return null;
  const facts = changes.map((c) => ({ danhHieu: c.name, nguoiGianh: c.gained.map((g) => `${g.name} (${g.detail})`), nguoiMat: c.lost.map((l) => l.name) }));
  return ensureNote(admin, badgeNoteKey(date), JSON.stringify(facts), {
    system: BADGE_NOTE_PROMPT,
    user: `Các danh hiệu vừa đổi chủ (JSON):\n${JSON.stringify(facts)}\n\nViết câu bình luận.`,
  });
}

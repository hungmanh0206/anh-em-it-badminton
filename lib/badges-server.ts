// Personal badges for Xếp hạng › Bảng vàng › Danh hiệu cá nhân: who holds each one (lib/badges.js) and, per badge, a
// short AI line for its holders (ai_notes "badges:<id>", rewritten when the holders change). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { BADGES, computeBadges } from "@/lib/badges";
import { ELO_LEVEL_ONE_SIZE } from "@/lib/elo/constants";
import { loadStatsPayload } from "@/lib/stats-server";

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Bạn viết 1 câu chúc mừng ngắn cho những người đang giữ một danh hiệu cá nhân của CLB.

Cách viết:
- Theo giọng văn của CLB ở trên; dưới 35 chữ; không markdown; tối đa 1 emoji.
- Gọi tên người giữ danh hiệu (nhiều người thì gọi chung cho vui), nhắc con số trong dữ liệu.
- Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về câu chúc mừng.`;

const nextMonth = (key: string) => {
  const [year, month] = key.split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
};

export async function badgeBoard(admin: SupabaseClient, { withNotes = false } = {}) {
  const [data, levels] = await Promise.all([
    loadStatsPayload(admin),
    admin.from("monthly_results").select("member_id, month, level_next_month").then(({ data: rows, error }) => {
      if (error) throw error;
      return (rows || []) as { member_id: string; month: string; level_next_month: string | number }[];
    }),
  ]);
  const members = data.members.filter((m) => m.active);
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  // A closed month's "level next month" is the member's Level in the month after it; the month still open (no rows
  // for the month after it yet) carries the Level of that month itself, set when the month before it was closed.
  const monthsWithRows = new Set(levels.map((row) => row.month));
  const levelOneMonths: Record<string, string[]> = {};
  levels.filter((row) => String(row.level_next_month) === "1").forEach((row) => {
    const inMonth = monthsWithRows.has(nextMonth(row.month)) ? nextMonth(row.month) : row.month;
    (levelOneMonths[row.member_id] ??= []).push(inMonth);
  });
  const levelOneNow = [...members].sort((x, y) => y.elo - x.elo).slice(0, ELO_LEVEL_ONE_SIZE).map((m) => m.id);
  const byMember = computeBadges(data, { names, levelOneMonths, levelOneNow });

  const badges = await Promise.all(BADGES.map(async (badge) => {
    const rows = members.map((m) => ({ name: m.name, username: m.username, ...byMember[m.id].find((b) => b.id === badge.id)! }));
    // Only the best of those who qualify (everyone tied for best); the rest show under "Tiến độ".
    const qualified = rows.filter((row) => row.earned);
    const best = Math.max(-Infinity, ...qualified.map((row) => row.score));
    const holders = qualified.filter((row) => row.score === best).map(({ name, username, detail }) => ({ name, username, detail, since: null }));
    const held = new Set(holders.map((holder) => holder.username));
    const others = rows.filter((row) => !held.has(row.username)).sort((x, y) => y.score - x.score).map(({ name, username, detail }) => ({ name, username, detail }));
    let note: string | null = null;
    const key = `badges:${badge.id}`;
    if (withNotes && holders.length) {
      const result = await ensureNote(admin, key, JSON.stringify(holders.map((h) => [h.name, h.detail])), {
        system: SYSTEM_PROMPT,
        user: `Danh hiệu "${badge.name}" (${badge.rule}). Người đang giữ (JSON):\n${JSON.stringify(holders.map(({ name, detail }) => ({ name, detail })))}\n\nViết câu chúc mừng.`,
      }).catch((error) => { console.error("badge note failed", badge.id, error); return null; });
      note = result?.content || null;
    } else {
      const { data: row, error } = await admin.from("ai_notes").select("content").eq("key", key).maybeSingle();
      if (error && !isMissingNotesTable(error)) throw error;
      note = (row as { content: string } | null)?.content || null;
    }
    return { ...badge, holders, others, note };
  }));
  return { badges };
}

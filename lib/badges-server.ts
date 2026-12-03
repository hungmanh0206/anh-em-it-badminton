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
  // A month closed with "Level 1 next month" puts the member in Level 1 in the month after it.
  const levelOneMonths: Record<string, string[]> = {};
  levels.filter((row) => String(row.level_next_month) === "1").forEach((row) => { (levelOneMonths[row.member_id] ??= []).push(nextMonth(row.month)); });
  const levelOneNow = [...members].sort((x, y) => y.elo - x.elo).slice(0, ELO_LEVEL_ONE_SIZE).map((m) => m.id);
  const byMember = computeBadges(data, { names, levelOneMonths, levelOneNow });

  const badges = await Promise.all(BADGES.map(async (badge) => {
    const rows = members.map((m) => ({ name: m.name, username: m.username, ...byMember[m.id].find((b) => b.id === badge.id)! }));
    const holders = rows.filter((row) => row.earned).map(({ name, username, detail, since }) => ({ name, username, detail, since: since ?? null }));
    const others = rows.filter((row) => !row.earned).map(({ name, username, detail }) => ({ name, username, detail }));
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

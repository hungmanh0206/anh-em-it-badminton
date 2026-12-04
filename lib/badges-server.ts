// Personal badges for Xếp hạng › Bảng vàng › Danh hiệu cá nhân: who holds each one (lib/badges.js) and, per badge, a
// short AI line for its holders (ai_notes "badges:<id>", rewritten when the holders change). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { BADGES, computeBadges } from "@/lib/badges";
import { loadStatsPayload } from "@/lib/stats-server";

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Bạn viết 1 câu chúc mừng ngắn cho những người đang giữ một danh hiệu cá nhân của CLB.

Cách viết:
- Theo giọng văn của CLB ở trên; dưới 35 chữ; không markdown; tối đa 1 emoji.
- Gọi tên người giữ danh hiệu (nhiều người thì gọi chung cho vui), nhắc con số trong dữ liệu.
- Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về câu chúc mừng.`;

export async function badgeBoard(admin: SupabaseClient, { withNotes = false } = {}) {
  const data = await loadStatsPayload(admin);
  const members = data.members.filter((m) => m.active);
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const byMember = computeBadges(data, { names, eloNow: Object.fromEntries(members.map((m) => [m.id, m.elo])) });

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

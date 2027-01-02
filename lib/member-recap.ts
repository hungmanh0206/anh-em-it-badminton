// AI comment on one member's form (Thành viên page): a few lines of Vietnamese from facts the code works out with the
// Thống kê functions (lib/member-recap-facts.js). Stored in public.member_recaps (migration 019); written the first
// time the page is opened and rewritten when the member's results change. Server only.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiEnabled, writeWithAI } from "@/lib/ai-writer";
import { buildMemberRecapFacts, memberRecapSource } from "@/lib/member-recap-facts";
import { loadStatsPayload } from "@/lib/stats-server";

const SYSTEM_PROMPT = `Bạn là huấn luyện viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em chơi đánh đôi mỗi thứ Bảy.
Bạn viết đoạn nhận xét ngắn về phong độ của một thành viên, để hiện trên trang cá nhân của người đó trong app.

Cách viết:
- Tiếng Việt tự nhiên, nói thẳng với người đó (xưng "bạn"), theo giọng văn của CLB ở trên.
- 4 đến 6 câu, khoảng 80–130 chữ, một đoạn văn liền. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 2 emoji.
- Nhận xét phong độ chung và gần đây (ELO, tỉ lệ thắng, chuỗi thắng/thua, 10 trận gần nhất: T là thắng, B là thua), đồng đội hợp nhất, đối thủ khó chơi nhất, và kết bằng một lời khuyên hoặc lời động viên cụ thể.
- patterns là những điểm mạnh, điểm yếu đã được số liệu chứng minh (confidence "rõ ràng" hoặc "có dấu hiệu"): nêu 1 cái đáng chú ý nhất kèm con số trong detail; "có dấu hiệu" thì nói dè dặt ("có vẻ", "đang hơi"). patterns rỗng thì không tự đặt ra quy luật nào. versusElo là số trận thắng so với ELO dự đoán; confidence "chưa chắc" thì chỉ nhắc nhẹ, không kết luận.
- Người đang phong độ thấp: động viên, nêu điểm sáng có trong dữ liệu (trận sát nút thắng, thắng ngược kèo, đi đều), góp ý nhẹ nhàng. Không chế giễu, không chê bai.
- Chỉ dùng tên và con số có trong dữ liệu. Không bịa thêm tình tiết. Mục nào là null thì bỏ qua.

Chỉ trả về đoạn nhận xét, không thêm lời dẫn.`;

export const isMissingMemberRecapTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("member_recaps"));

/**
 * Makes sure a member has an up-to-date comment. Returns the stored one (content "" when it was removed and nothing
 * changed since), or null when there is none to write. `force` rewrites it even if nothing changed.
 */
export async function ensureMemberRecap(admin: SupabaseClient, memberId: string, { force = false } = {}) {
  if (!aiEnabled()) return null;
  const { data: existing, error: readError } = await admin.from("member_recaps").select("content, source_hash, generated_at").eq("member_id", memberId).maybeSingle();
  if (readError) {
    if (isMissingMemberRecapTable(readError)) return null;
    throw readError;
  }
  const data = await loadStatsPayload(admin);
  const sourceHash = createHash("sha256").update(memberRecapSource(data, memberId)).digest("hex");
  if (existing && existing.source_hash === sourceHash && !force) return existing;

  const facts = buildMemberRecapFacts(data, memberId);
  if (!facts || !facts.matches) return null;
  const { text, model } = await writeWithAI(SYSTEM_PROMPT, `Số liệu của thành viên (JSON):\n${JSON.stringify(facts)}\n\nViết đoạn nhận xét phong độ.`);
  const row = { member_id: memberId, content: text, source_hash: sourceHash, model, generated_at: new Date().toISOString() };
  const { error: writeError } = await admin.from("member_recaps").upsert(row, { onConflict: "member_id" });
  if (writeError) throw writeError;
  return row;
}

/** Someone removed the comment; an empty row keeps it removed until the member's results change or someone asks again. */
export async function dismissMemberRecap(admin: SupabaseClient, memberId: string) {
  const data = await loadStatsPayload(admin);
  const sourceHash = createHash("sha256").update(memberRecapSource(data, memberId)).digest("hex");
  const { error } = await admin.from("member_recaps").upsert({ member_id: memberId, content: "", source_hash: sourceHash, model: null, generated_at: new Date().toISOString() }, { onConflict: "member_id" });
  if (error) throw error;
}

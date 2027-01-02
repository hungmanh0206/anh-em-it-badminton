// AI summary of a month: a short Vietnamese write-up of the month (champion, podium, ELO moves, best pair, level
// changes) from facts the code works out (lib/month-recap-facts.js). Stored in public.month_recaps (migration 018),
// updated as results come in and when the month closes. Server only.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiEnabled, writeWithAI } from "@/lib/ai-writer";
import { todayContext } from "@/lib/month-context";
import { buildMonthRecapFacts, monthRecapSource } from "@/lib/month-recap-facts";

type ResultRow = { member_id: string; rank: number; total_points: number; point_diff: number; matches_played: number; level_next_month: number | string };
type StoredMatch = { id: string; session_id: string; match_no: number; team_a: string[]; team_b: string[]; score_a: number | null; score_b: number | null };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em chơi đánh đôi mỗi thứ Bảy.
Bạn viết đoạn tổng kết một tháng thi đấu, để cả CLB đọc trong app và gửi vào nhóm chat.

Cách viết:
- Tiếng Việt tự nhiên, theo giọng văn của CLB ở trên.
- 5 đến 7 câu, khoảng 110–170 chữ, một đoạn văn liền. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 2 emoji.
- Tháng đã chốt (closed = true): mở đầu bằng nhà vô địch (điểm, hiệu số hoặc tỉ lệ thắng), rồi hai người về nhì và ba.
- Tháng đang diễn ra (closed = false): calendar cho biết hôm nay và đã đấu bao nhiêu trong tổng số buổi của tháng; đây là tạm tổng kết đến hiện tại, chưa có nhà vô địch chính thức; nói ai đang dẫn đầu, ai bám đuổi, và nhắc còn các buổi phía trước. Không nói về lên/xuống Level.
- Nhắc thêm vài điểm nổi bật có trong dữ liệu: ai lên ELO nhiều nhất, cặp đôi ăn ý nhất, người chăm chỉ nhất, trận thắng đậm nhất, ai lên hoặc xuống Level; kết bằng một câu hẹn buổi tiếp theo nếu tháng đang diễn ra, hoặc hẹn tháng sau nếu tháng đã chốt.
- Chỉ dùng tên, tỉ số và con số có trong dữ liệu. Không bịa thêm tình tiết không có trong dữ liệu. Mục nào là null hoặc rỗng thì bỏ qua.
- Gọi người chơi bằng tên như trong dữ liệu. Tỉ số viết dạng 21-19.

Chỉ trả về đoạn tổng kết, không thêm lời dẫn.`;

export const isMissingMonthRecapTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("month_recaps"));

const isMonthKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-01$/.test(value);
const shiftMonth = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
};

async function loadMonth(admin: SupabaseClient, month: string) {
  const nextMonth = shiftMonth(month, 1);
  const [results, previous, nextCount, sessions, profiles] = await Promise.all([
    admin.from("monthly_results").select("member_id, rank, total_points, point_diff, matches_played, level_next_month").eq("month", month),
    admin.from("monthly_results").select("member_id, level_next_month").eq("month", shiftMonth(month, -1)),
    admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", nextMonth),
    admin.from("play_sessions").select("id, session_date").gte("session_date", month).lt("session_date", nextMonth),
    admin.from("profiles").select("id, full_name"),
  ]);
  for (const result of [results, previous, nextCount, sessions, profiles]) if (result.error) throw result.error;
  const sessionRows = (sessions.data || []) as { id: string; session_date: string }[];
  const { data: matches, error: matchError } = sessionRows.length
    ? await admin.from("matches").select("id, session_id, match_no, team_a, team_b, score_a, score_b").in("session_id", sessionRows.map((session) => session.id))
    : { data: [], error: null };
  if (matchError) throw matchError;
  const matchRows = (matches || []) as StoredMatch[];
  const { data: eloChanges, error: eloError } = matchRows.length
    ? await admin.from("elo_history").select("member_id, match_id, elo_change").in("match_id", matchRows.map((match) => match.id))
    : { data: [], error: null };
  if (eloError) console.error("month recap: ELO history unavailable", eloError);
  return {
    // A month is closed once the month after it has its ranking rows (lib/match-result.js isMonthClosed).
    closed: (nextCount.count || 0) > 0,
    results: (results.data || []) as ResultRow[],
    previousLevels: Object.fromEntries(((previous.data || []) as { member_id: string; level_next_month: string }[]).map((row) => [row.member_id, row.level_next_month])),
    sessions: sessionRows,
    matches: matchRows,
    names: Object.fromEntries(((profiles.data || []) as { id: string; full_name: string }[]).map((profile) => [profile.id, profile.full_name])),
    eloChanges: eloError ? [] : eloChanges || [],
  };
}

function monthSourceHash(data: Awaited<ReturnType<typeof loadMonth>>) {
  const source = monthRecapSource(data);
  return createHash("sha256").update(data.closed ? source : `${source}|open`).digest("hex");
}

/**
 * Makes sure a month has an up-to-date summary: the final one once it is closed, a running one while it is in progress
 * (rewritten as results come in). Returns the stored one, or null when there is none to write (no matches, no AI key,
 * migration not run). `force` rewrites it even if the results are unchanged.
 */
export async function ensureMonthRecap(admin: SupabaseClient, month: string, { force = false } = {}) {
  if (!aiEnabled() || !isMonthKey(month)) return null;
  const data = await loadMonth(admin, month);

  const sourceHash = monthSourceHash(data);
  const { data: existing, error: readError } = await admin.from("month_recaps").select("content, source_hash, generated_at").eq("month", month).maybeSingle();
  if (readError) {
    if (isMissingMonthRecapTable(readError)) return null;
    throw readError;
  }
  if (existing && existing.source_hash === sourceHash && !force) return existing;

  const monthFacts = { ...buildMonthRecapFacts({ month, ...data }), closed: data.closed, ...(data.closed ? {} : { levelChanges: [] }) };
  if (!monthFacts.matchCount || !monthFacts.champion) return null;
  // Where the month stands today: finished, or how many of its sessions are played so far.
  const now = data.closed ? null : await todayContext(admin, (id) => data.names[id] ?? "?");
  const facts = { ...monthFacts, calendar: now && now.month === `tháng ${Number(month.slice(5, 7))}/${month.slice(0, 4)}`
    ? { today: now.today, sessionsPlayed: now.sessionsPlayed, sessionsInMonth: now.sessionsInMonth }
    : { note: data.closed ? "Tháng này đã kết thúc và đã chốt sổ." : "Tháng này đã hết các buổi, đang chờ chốt sổ." } };
  const { text, model } = await writeWithAI(SYSTEM_PROMPT, `Dữ liệu tháng thi đấu (JSON):\n${JSON.stringify(facts)}\n\nViết đoạn tổng kết tháng này.`);
  const row = { month, content: text, source_hash: sourceHash, model, generated_at: new Date().toISOString() };
  const { error: writeError } = await admin.from("month_recaps").upsert(row, { onConflict: "month" });
  if (writeError) throw writeError;
  return row;
}

/** An Admin removed the summary; an empty row keeps it removed until the month's results change or someone asks again. */
export async function dismissMonthRecap(admin: SupabaseClient, month: string) {
  const data = await loadMonth(admin, month);
  const sourceHash = monthSourceHash(data);
  const { error } = await admin.from("month_recaps").upsert({ month, content: "", source_hash: sourceHash, model: null, generated_at: new Date().toISOString() }, { onConflict: "month" });
  if (error) throw error;
}

/** Closed months among the last few, newest first: the ones the daily cron keeps summarised. */
export async function recentClosedMonths(admin: SupabaseClient, count = 2) {
  const { data, error } = await admin.from("monthly_results").select("month").gte("month", shiftMonth(new Date().toISOString().slice(0, 7) + "-01", -count));
  if (error) throw error;
  const months = new Set(((data || []) as { month: string }[]).map((row) => row.month));
  return [...months].filter((month) => months.has(shiftMonth(month, 1))).sort().reverse();
}

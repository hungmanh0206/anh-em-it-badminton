// What a match's expanded row shows (Lịch thi đấu): each team's ELO and chance to win, how each pair has done together,
// every earlier meeting of exactly these two pairs, and a one- or two-sentence AI prediction for a match not played yet
// (ai_notes "match:<session id>:<line-up>", written once). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { ELO_SCALE } from "@/lib/elo/constants";
import { loadStatsPayload } from "@/lib/stats-server";

type StatMatch = { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Bạn viết 1–2 câu dự đoán ngắn cho MỘT trận sắp đấu, dựa trên dữ liệu: khả năng thắng theo ELO, thành tích khi đánh chung của từng cặp, các lần hai cặp gặp nhau, phong độ 5 trận gần nhất (T thắng, B thua).

Cách viết:
- Tiếng Việt theo giọng văn của CLB ở trên: một câu dí dỏm. Không markdown, không gạch đầu dòng; tối đa 1 emoji. Dưới 45 chữ.
- Nói đội nào được đánh giá nhỉnh hơn và vì sao (một lý do có trong dữ liệu), hoặc nói trận cân nếu hai bên gần 50-50.
- Đây là dự đoán, không khẳng định kết quả. Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về câu dự đoán.`;

const sameTeam = (team: string[], ids: string[]) => team.length === 2 && ids.every((id) => team.includes(id));

export type InsightRequest = { sessionId: string; a: [string, string]; b: [string, string] };

/** The match's facts; null when a player is not a club member. */
async function insightFacts(admin: SupabaseClient, { a, b }: InsightRequest) {
  const data = await loadStatsPayload(admin);
  const byUsername = new Map(data.members.map((member) => [member.username, member]));
  if ([...a, ...b].some((username) => !byUsername.has(username))) return null;
  const idsA = a.map((u) => byUsername.get(u)!.id), idsB = b.map((u) => byUsername.get(u)!.id);
  const eloA = (byUsername.get(a[0])!.elo + byUsername.get(a[1])!.elo) / 2;
  const eloB = (byUsername.get(b[0])!.elo + byUsername.get(b[1])!.elo) / 2;
  const chanceA = 1 / (1 + 10 ** ((eloB - eloA) / ELO_SCALE));
  const matches = data.matches as StatMatch[];
  const pairRecord = (ids: string[]) => {
    const together = matches.filter((m) => sameTeam(m.a, ids) || sameTeam(m.b, ids));
    const wins = together.filter((m) => (sameTeam(m.a, ids) ? m.sa > m.sb : m.sb > m.sa)).length;
    return { matches: together.length, wins };
  };
  // Every earlier meeting of exactly these two pairs, newest first, scored from team A's side.
  const meetings = matches
    .filter((m) => (sameTeam(m.a, idsA) && sameTeam(m.b, idsB)) || (sameTeam(m.a, idsB) && sameTeam(m.b, idsA)))
    .map((m) => {
      const aIsA = sameTeam(m.a, idsA);
      const scoreA = aIsA ? m.sa : m.sb, scoreB = aIsA ? m.sb : m.sa;
      return { date: m.date, scoreA, scoreB, aWon: scoreA > scoreB };
    })
    .sort((x, y) => (x.date < y.date ? 1 : -1));
  const form = (id: string) => matches.filter((m) => m.a.includes(id) || m.b.includes(id)).slice(-5)
    .map((m) => ((m.a.includes(id) ? m.sa > m.sb : m.sb > m.sa) ? "T" : "B")).join("");
  const name = (u: string) => byUsername.get(u)!.name;
  return {
    teamA: { names: a.map(name), elo: Math.round(eloA), chance: Math.round(chanceA * 100), together: pairRecord(idsA), form: idsA.map(form) },
    teamB: { names: b.map(name), elo: Math.round(eloB), chance: 100 - Math.round(chanceA * 100), together: pairRecord(idsB), form: idsB.map(form) },
    meetings,
  };
}

const noteKey = ({ sessionId, a, b }: InsightRequest) => `match:${sessionId}:${a.join("+")}|${b.join("+")}`;

/**
 * The expanded row's facts and the stored prediction. With `predict` (a match not played yet) the prediction is written
 * when there is none; otherwise only a stored one is returned.
 */
export async function matchInsight(admin: SupabaseClient, request: InsightRequest, { predict = false } = {}) {
  const facts = await insightFacts(admin, request);
  if (!facts) return null;
  const key = noteKey(request);
  let prediction: string | null = null;
  if (predict) {
    const note = await ensureNote(admin, key, JSON.stringify([request.a, request.b]), {
      system: SYSTEM_PROMPT,
      user: `Dữ liệu trận (JSON; chance là % khả năng thắng theo ELO; together là số trận và số thắng khi đánh chung; meetings là các lần hai cặp gặp nhau, aWon là đội A thắng):\n${JSON.stringify(facts)}\n\nViết câu dự đoán cho trận này.`,
    });
    prediction = note?.content ?? null;
  } else {
    const { data, error } = await admin.from("ai_notes").select("content").eq("key", key).maybeSingle();
    if (error && !isMissingNotesTable(error)) throw error;
    prediction = (data as { content: string } | null)?.content ?? null;
  }
  return { ...facts, prediction };
}

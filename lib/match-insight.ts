// What a match's expanded row shows (Lịch thi đấu): each team's ELO and chance to win, how each pair has done together,
// every earlier meeting of exactly these two pairs, and a one- or two-sentence AI prediction for a match not played yet
// (ai_notes "match:<session id>:<line-up>", written once). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { ELO_SCALE } from "@/lib/elo/constants";
import { loadStatsPayload } from "@/lib/stats-server";

type StatMatch = { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number; expA: number | null };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Bạn viết 1–2 câu dự đoán ngắn cho MỘT trận sắp đấu, dựa trên dữ liệu: khả năng thắng theo ELO, thành tích khi đánh chung của từng cặp, các lần hai cặp gặp nhau, phong độ 5 trận gần nhất (T thắng, B thua).

Cách viết:
- Tiếng Việt theo giọng văn của CLB ở trên: một câu dí dỏm. Không markdown, không gạch đầu dòng; tối đa 1 emoji. Dưới 45 chữ.
- Nói đội nào được đánh giá nhỉnh hơn và vì sao (một lý do có trong dữ liệu), hoặc nói trận cân nếu hai bên gần 50-50.
- Lý do phải có đủ trận mới đáng tin: thành tích đánh chung hay đối đầu dưới 3 trận thì không lấy làm lý do chính. eloTrack cho biết ở CLB đội được ELO chọn thắng bao nhiêu trận (similar là các trận chênh lệch giống trận này); có thể dùng để nói kèo chắc hay dễ bất ngờ.
- Đây là dự đoán, không khẳng định kết quả. Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về câu dự đoán.`;

const RESULT_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Một trận VỪA KẾT THÚC. Bạn viết 1–2 câu sau trận: chúc mừng đội thắng và động viên đội thua, dựa trên dữ liệu: tỉ số, khả năng thắng theo ELO TRƯỚC trận (thắng đúng kèo hay ngược kèo), thành tích khi đánh chung.

Cách viết:
- Tiếng Việt theo giọng văn của CLB ở trên: chúc mừng tưng bừng, động viên đội thua thật lòng (trêu nhẹ được, không chê bai). Không markdown, không gạch đầu dòng; tối đa 1 emoji. Dưới 50 chữ.
- Nhắc tỉ số. Nếu đội thắng có khả năng thắng dưới 50% trước trận thì khen pha ngược kèo; trận cách nhau 2 điểm hoặc vào deuce thì khen trận căng.
- Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về câu bình luận sau trận.`;

const sameTeam = (team: string[], ids: string[]) => team.length === 2 && ids.every((id) => team.includes(id));

export type InsightRequest = { sessionId: string; a: [string, string]; b: [string, string]; matchNo?: number };

/** The match's facts; null when a player is not a club member. */
export async function matchInsightFacts(admin: SupabaseClient, { sessionId, a, b, matchNo }: InsightRequest) {
  const [data, session] = await Promise.all([
    loadStatsPayload(admin),
    admin.from("play_sessions").select("session_date").eq("id", sessionId).maybeSingle().then(({ data: row, error }) => {
      if (error) throw error;
      return row as { session_date: string } | null;
    }),
  ]);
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
  // How often ELO's pick has won in this club: overall, and in matches about as lopsided as this one.
  const lean = Math.max(chanceA, 1 - chanceA);
  const rated = matches.filter((m) => typeof m.expA === "number" && m.expA !== 0.5 && m.sa !== m.sb);
  const pickWon = (m: StatMatch) => (m.expA! > 0.5) === (m.sa > m.sb);
  const similar = rated.filter((m) => Math.abs(Math.max(m.expA!, 1 - m.expA!) - lean) <= 0.075);
  const eloTrack = {
    matches: rated.length, pickWon: rated.filter(pickWon).length,
    similarMatches: similar.length, similarPickWon: similar.filter(pickWon).length,
  };
  // The match itself once its score is saved (the same four players, this session, this match number), from team A's
  // side, with the chance ELO gave team A before it.
  const played = session && matchNo ? matches.find((m) => m.date === session.session_date && m.no === matchNo
    && ((sameTeam(m.a, idsA) && sameTeam(m.b, idsB)) || (sameTeam(m.a, idsB) && sameTeam(m.b, idsA)))) : undefined;
  const result = played ? (() => {
    const aIsA = sameTeam(played.a, idsA);
    const scoreA = aIsA ? played.sa : played.sb, scoreB = aIsA ? played.sb : played.sa;
    const before = typeof played.expA === "number" ? (aIsA ? played.expA : 1 - played.expA) : null;
    return { scoreA, scoreB, aWon: scoreA > scoreB, chanceABefore: before === null ? null : Math.round(before * 100) };
  })() : null;
  return {
    result,
    teamA: { names: a.map(name), elo: Math.round(eloA), chance: Math.round(chanceA * 100), together: pairRecord(idsA), form: idsA.map(form) },
    teamB: { names: b.map(name), elo: Math.round(eloB), chance: 100 - Math.round(chanceA * 100), together: pairRecord(idsB), form: idsB.map(form) },
    meetings,
    eloTrack,
  };
}

const noteKey = ({ sessionId, a, b }: InsightRequest) => `match:${sessionId}:${a.join("+")}|${b.join("+")}`;
const resultKey = ({ sessionId, a, b }: InsightRequest) => `result:${sessionId}:${a.join("+")}|${b.join("+")}`;

async function storedNote(admin: SupabaseClient, key: string) {
  const { data, error } = await admin.from("ai_notes").select("content").eq("key", key).maybeSingle();
  if (error && !isMissingNotesTable(error)) throw error;
  return (data as { content: string } | null)?.content || null;
}

/**
 * The expanded row's facts, the prediction written before the match and, once its score is saved, the AI's words after
 * it. `mode` "predict" writes the prediction when there is none (a match still to play); "result" writes the after-match
 * words (rewritten when the score changes); otherwise only stored texts are returned.
 */
export async function matchInsight(admin: SupabaseClient, request: InsightRequest, { mode = "none" }: { mode?: "none" | "predict" | "result" } = {}) {
  const facts = await matchInsightFacts(admin, request);
  if (!facts) return null;
  let prediction = await storedNote(admin, noteKey(request));
  let afterMatch = facts.result ? await storedNote(admin, resultKey(request)) : null;
  const factsJson = JSON.stringify(facts);
  if (mode === "predict" && !facts.result && !prediction) {
    const note = await ensureNote(admin, noteKey(request), JSON.stringify([request.a, request.b]), {
      system: SYSTEM_PROMPT,
      user: `Dữ liệu trận (JSON; chance là % khả năng thắng theo ELO; together là số trận và số thắng khi đánh chung; meetings là các lần hai cặp gặp nhau, aWon là đội A thắng; eloTrack: matches/pickWon là số trận và số lần đội được ELO chọn thắng, similarMatches/similarPickWon là như vậy với các trận chênh lệch giống trận này):\n${factsJson}\n\nViết câu dự đoán cho trận này.`,
    });
    prediction = note?.content || null;
  }
  if (mode === "result" && facts.result) {
    const note = await ensureNote(admin, resultKey(request), JSON.stringify([request.a, request.b, facts.result.scoreA, facts.result.scoreB]), {
      system: RESULT_PROMPT,
      user: `Dữ liệu trận vừa xong (JSON; result.scoreA/scoreB là tỉ số của đội A/đội B, result.aWon là đội A thắng, result.chanceABefore là % khả năng thắng của đội A theo ELO trước trận; together là thành tích khi đánh chung, đã gồm trận này):\n${factsJson}\n\nViết câu bình luận sau trận.`,
    });
    afterMatch = note?.content || null;
  }
  return { ...facts, prediction, afterMatch };
}

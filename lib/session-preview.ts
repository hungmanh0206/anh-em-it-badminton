// AI preview of a session before it is played (step 3, Lịch thi đấu): which match to watch, which one is lopsided, who
// can gain the most ELO. The schedule lives in the app (the library + the drawn numbers), so the page sends the line-up;
// the server checks every player and works the numbers out from the stored ELO and results. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dismissNote, ensureNote } from "@/lib/ai-notes";
import { ELO_K_FACTOR, ELO_SCALE } from "@/lib/elo/constants";
import { dayLabel, sessionContext } from "@/lib/month-context";
import { loadStatsPayload } from "@/lib/stats-server";

export type LineupMatch = { a: [string, string]; b: [string, string] };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em chơi đánh đôi mỗi thứ Bảy.
Bạn viết đoạn nhận định ngắn TRƯỚC một buổi thi đấu, khi lịch vừa được xếp, để anh em đọc trong app trước khi ra sân.

Cách viết:
- Tiếng Việt tự nhiên, theo giọng văn của CLB ở trên.
- 4 đến 6 câu, khoảng 80–130 chữ, một đoạn văn liền. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 2 emoji.
- Nhắc đến: trận cân nhất đáng xem nhất, trận kèo lệch nhất (đội cửa dưới có cơ hội làm nên bất ngờ), người có nhiều cơ hội lên ELO nhất, ai đang có phong độ tốt hoặc cần lấy lại phong độ; kết bằng lời chúc cả buổi.
- "Khả năng thắng" là ước tính theo ELO, không phải chắc chắn; nói như nhận định, đừng khẳng định kết quả.
- Chỉ dùng tên và con số có trong dữ liệu. Không bịa thêm tình tiết. Gọi trận bằng số trận (Trận 1, Trận 2…).
- Ngày lấy đúng từ calendar.day (buổi có thể bị dời khỏi thứ Bảy; có movedFrom thì buổi đã dời). Dựa vào calendarNote: buổi đầu tháng thì nói cuộc đua tháng mới bắt đầu, ai cũng 0 điểm (có thể nhắc nhà vô địch tháng trước); buổi cuối tháng thì nói đây là buổi quyết định.

Chỉ trả về đoạn nhận định, không thêm lời dẫn.`;

const noteKey = (sessionId: string) => `preview:${sessionId}`;

/** Checks the line-up against the session and the club, and works out the preview's facts. */
async function previewFacts(admin: SupabaseClient, sessionId: string, lineup: LineupMatch[]) {
  const [{ data: session, error }, data] = await Promise.all([
    admin.from("play_sessions").select("id, session_date, status").eq("id", sessionId).single(),
    loadStatsPayload(admin),
  ]);
  if (error) throw error;
  const byUsername = new Map(data.members.map((member) => [member.username, member]));
  const players = [...new Set(lineup.flatMap((match) => [...match.a, ...match.b]))];
  if (!lineup.length || players.some((username) => !byUsername.has(username))) return null;

  const ranked = data.members.filter((member) => member.active).sort((x, y) => y.elo - x.elo);
  const formOf = (id: string) => (data.matches as { a: string[]; b: string[]; sa: number; sb: number }[])
    .filter((m) => m.a.includes(id) || m.b.includes(id)).slice(-5)
    .map((m) => ((m.a.includes(id) ? m.sa > m.sb : m.sb > m.sa) ? "T" : "B")).join("");
  const elo = (username: string) => byUsername.get(username)!.elo;
  const name = (username: string) => byUsername.get(username)!.name;
  const matches = lineup.map((match, index) => {
    const eloA = (elo(match.a[0]) + elo(match.a[1])) / 2;
    const eloB = (elo(match.b[0]) + elo(match.b[1])) / 2;
    const chanceA = 1 / (1 + 10 ** ((eloB - eloA) / ELO_SCALE));
    return { no: index + 1, teamA: match.a.map(name), teamB: match.b.map(name), eloA: Math.round(eloA), eloB: Math.round(eloB), chanceA: Math.round(chanceA * 100), chanceB: 100 - Math.round(chanceA * 100) };
  });
  // Upside: what each player stands to gain if every one of their matches is won (underdogs gain the most).
  const upside = new Map<string, number>();
  lineup.forEach((match) => {
    const eloA = (elo(match.a[0]) + elo(match.a[1])) / 2;
    const eloB = (elo(match.b[0]) + elo(match.b[1])) / 2;
    const chanceA = 1 / (1 + 10 ** ((eloB - eloA) / ELO_SCALE));
    match.a.forEach((u) => upside.set(u, (upside.get(u) ?? 0) + ELO_K_FACTOR * (1 - chanceA)));
    match.b.forEach((u) => upside.set(u, (upside.get(u) ?? 0) + ELO_K_FACTOR * chanceA));
  });
  const balance = (m: { chanceA: number }) => Math.abs(m.chanceA - 50);
  const closest = [...matches].sort((x, y) => balance(x) - balance(y))[0];
  const lopsided = [...matches].sort((x, y) => balance(y) - balance(x))[0];
  const mostUpside = [...upside.entries()].sort((x, y) => y[1] - x[1])[0];

  return {
    calendar: await sessionContext(admin, session.session_date, (id) => data.members.find((m) => m.id === id)?.name ?? "?"),
    matches,
    players: players.map((username) => {
      const member = byUsername.get(username)!;
      return { name: member.name, elo: Math.round(member.elo), eloRank: ranked.findIndex((m) => m.id === member.id) + 1, last5: formOf(member.id) };
    }),
    closestMatch: closest?.no ?? null,
    mostLopsidedMatch: lopsided && lopsided.no !== closest?.no ? lopsided.no : null,
    mostToGain: mostUpside ? { name: name(mostUpside[0]), eloIfAllWon: Math.round(mostUpside[1]) } : null,
  };
}

/** The session's preview, written when there is none yet or the line-up changed (or on request). */
export async function ensureSessionPreview(admin: SupabaseClient, sessionId: string, lineup: LineupMatch[], { force = false } = {}) {
  const facts = await previewFacts(admin, sessionId, lineup);
  if (!facts) return null;
  // The day too: a session moved to another day gets a preview that says so.
  return ensureNote(admin, noteKey(sessionId), previewSource(lineup, facts.calendar.day), {
    system: SYSTEM_PROMPT,
    user: `Dữ liệu buổi sắp đấu (JSON; chanceA/chanceB là % khả năng thắng theo ELO):\n${JSON.stringify(facts)}\n\nViết đoạn nhận định trước buổi đấu.`,
  }, { force });
}

const previewSource = (lineup: LineupMatch[], day: string) => JSON.stringify([lineup, day]);

export async function dismissSessionPreview(admin: SupabaseClient, sessionId: string, lineup: LineupMatch[]) {
  const { data: session } = await admin.from("play_sessions").select("session_date").eq("id", sessionId).maybeSingle();
  return dismissNote(admin, noteKey(sessionId), previewSource(lineup, session ? dayLabel((session as { session_date: string }).session_date) : ""));
}

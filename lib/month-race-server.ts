// The current month's title race (Xếp hạng › Bảng xếp hạng): chances worked out by lib/month-race.js from the month's
// standings, ELO and attendance, plus a short AI comment (ai_notes "race:<month>"). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dismissNote, ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { ELO_SCALE } from "@/lib/elo/constants";
import { RACE_RUNS, simulateMonthRace } from "@/lib/month-race";
import { dateKey, sessionDatesOfMonth } from "@/lib/session-dates";
import { todayContext } from "@/lib/month-context";
import { loadStatsPayload } from "@/lib/stats-server";

type ResultRow = { member_id: string; total_points: number; point_diff: number; points_for: number; matches_played: number };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em chơi đánh đôi mỗi thứ Bảy.
Bạn viết 2–3 câu bình luận ngắn về cuộc đua vô địch tháng, dựa trên khả năng vô địch đã được tính bằng giả lập.

Cách viết:
- Tiếng Việt tự nhiên, theo giọng văn của CLB ở trên. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 1 emoji.
- Nói ai đang là ứng viên số một, ai bám đuổi, và cuộc đua còn mở hay gần như ngã ngũ (dựa vào số buổi còn lại).
- Xem calendar: sessionsPlayed = 0 nghĩa là tháng MỚI BẮT ĐẦU, chưa đấu buổi nào, mọi người đều 0 điểm: nói đây là dự đoán đầu tháng chỉ dựa vào ELO và độ chăm đi, KHÔNG nói ai "đang dẫn", "đang đứng đầu" hay "bám đuổi". previousMonth là tháng vừa kết thúc (có thể nhắc nhẹ nhà vô địch tháng đó); đừng lẫn tháng đó với tháng đang đua.
- Đây là dự đoán theo ELO và tỉ lệ đi đều, không chắc chắn; đừng khẳng định kết quả.
- Chỉ dùng tên và con số có trong dữ liệu.

Chỉ trả về đoạn bình luận.`;

const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const noteKey = (month: string) => `race:${month}`;

/** The month in progress: how many of its sessions are still to play, and whether it has been closed already. */
export async function monthSessionsLeft(admin: SupabaseClient) {
  const today = vnToday();
  const month = `${today.slice(0, 7)}-01`;
  const [year, monthIndex] = month.split("-").map(Number);
  const nextMonth = monthIndex === 12 ? `${year + 1}-01-01` : `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
  const [nextRows, sessions] = await Promise.all([
    admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", nextMonth),
    admin.from("play_sessions").select("session_date, status").gte("session_date", month).lt("session_date", nextMonth),
  ]);
  if (nextRows.error) throw nextRows.error;
  if (sessions.error) throw sessions.error;
  // Sessions still to play this month: the club's Saturdays (moved ones included) from today on, not yet completed.
  const completed = new Set(((sessions.data || []) as { session_date: string; status: string }[]).filter((s) => s.status === "completed").map((s) => s.session_date));
  const sessionsLeft = sessionDatesOfMonth(new Date(year, monthIndex - 1, 1)).map(dateKey).filter((key) => key >= today && !completed.has(key)).length;
  return { today, month, sessionsLeft, closed: (nextRows.count || 0) > 0 };
}

/** The race of the month in progress, or null when there is nothing to race for (no session left, month closed). */
export async function monthRace(admin: SupabaseClient) {
  const [left, results, data] = await Promise.all([
    monthSessionsLeft(admin),
    admin.from("monthly_results").select("member_id, total_points, point_diff, points_for, matches_played").eq("month", `${vnToday().slice(0, 7)}-01`),
    loadStatsPayload(admin),
  ]);
  if (results.error) throw results.error;
  if (left.closed) return null;
  const { month, sessionsLeft } = left;

  // Attendance: how often each member came over the club's last eight played sessions (at least a little either way).
  const recent = (data.sessions as { date: string; present: string[] }[]).slice(-8);
  const attendance = (id: string) => (recent.length ? Math.min(0.95, Math.max(0.15, recent.filter((s) => s.present.includes(id)).length / recent.length)) : 0.7);
  const rows = new Map(((results.data || []) as ResultRow[]).map((row) => [row.member_id, row]));
  const players = data.members.filter((member) => member.active).map((member) => {
    const row = rows.get(member.id);
    return { id: member.id, name: member.name, username: member.username, elo: member.elo, attendance: attendance(member.id), points: row?.total_points ?? 0, pointDiff: row?.point_diff ?? 0, pointsFor: row?.points_for ?? 0, matches: row?.matches_played ?? 0 };
  });
  if (!players.some((p) => p.matches > 0) && sessionsLeft === 0) return null;

  const chances = simulateMonthRace({ players, sessionsLeft, scale: ELO_SCALE });
  const usernameOf = new Map(players.map((p) => [p.id, p.username]));
  return {
    month,
    sessionsLeft,
    runs: RACE_RUNS,
    rows: chances.map((row) => ({ name: row.name, username: usernameOf.get(row.id) ?? "", points: row.points, chance: Math.round(row.chance * 1000) / 10 })),
  };
}

type Race = NonNullable<Awaited<ReturnType<typeof monthRace>>>;

// The comment follows the race only when it really moves: chances rounded to 5 points, and the sessions left.
const raceSource = (race: Race) => JSON.stringify([race.sessionsLeft, race.rows.some((row) => row.points > 0), race.rows.filter((row) => row.chance >= 1).map((row) => [row.name, Math.round(row.chance / 5) * 5])]);

export async function ensureRaceNote(admin: SupabaseClient, race: Race, { force = false } = {}) {
  const contenders = race.rows.filter((row) => row.chance > 0).slice(0, 6);
  const { data: profiles } = await admin.from("profiles").select("id, full_name");
  const names = new Map(((profiles || []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const calendar = await todayContext(admin, (id) => names.get(id) ?? "?");
  return ensureNote(admin, noteKey(race.month), raceSource(race), {
    system: SYSTEM_PROMPT,
    user: `Dữ liệu (JSON; chance là % khả năng vô địch, points là điểm hiện tại; sessionsLeft là số buổi còn lại trong tháng; calendar.sessionsPlayed là số buổi đã đấu trong tháng, calendar.previousMonth là tháng vừa kết thúc):\n${JSON.stringify({ month: race.month.slice(0, 7), sessionsLeft: race.sessionsLeft, calendar, contenders: contenders.map(({ name, points, chance }) => ({ name, points, chance })) })}\n\nViết bình luận cuộc đua vô địch tháng.`,
  }, { force });
}

export const dismissRaceNote = (admin: SupabaseClient, race: Race) => dismissNote(admin, noteKey(race.month), raceSource(race));

/** The stored comment, without calling the AI (null when none, or the table is missing). */
export async function storedRaceNote(admin: SupabaseClient, month: string) {
  const { data, error } = await admin.from("ai_notes").select("content").eq("key", noteKey(month)).maybeSingle();
  if (error) {
    if (isMissingNotesTable(error)) return null;
    throw error;
  }
  return (data as { content: string } | null)?.content ?? null;
}

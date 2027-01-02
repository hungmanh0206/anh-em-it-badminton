// Where a day sits in the club's calendar, said in words the AI can use as is: its real weekday (a moved session is not
// on a Saturday), which session of the month it is, whether the month is just starting or about to be decided, and how
// the month before ended. Every AI text about a session or a month gets it, so none mixes up the month just finished
// with the one just begun. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSessionChanges } from "@/lib/session-changes-server";
import { dateFromKey, dateKey, movedSessionChangeOn, sessionDatesOfMonth } from "@/lib/session-dates";

const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const monthLabel = (key: string) => `tháng ${Number(key.slice(5, 7))}/${key.slice(0, 4)}`;
export const dayLabel = (key: string) => `${WEEKDAYS[dateFromKey(key).getDay()]}, ${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;
const previousMonthKey = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
};

type ResultRow = { member_id: string; total_points: number; point_diff: number; points_for: number; matches_played: number };

/** How a month ended: whether it is closed and who won it (the standings' order: points, difference, points won, fewer matches). */
export async function monthOutcome(admin: SupabaseClient, month: string, nameOf: (id: string) => string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const [rows, nextRows] = await Promise.all([
    admin.from("monthly_results").select("member_id, total_points, point_diff, points_for, matches_played").eq("month", month),
    admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", next),
  ]);
  const ranked = ((rows.data || []) as ResultRow[]).filter((r) => r.matches_played > 0)
    .sort((a, b) => b.total_points - a.total_points || b.point_diff - a.point_diff || b.points_for - a.points_for || a.matches_played - b.matches_played);
  return { month: monthLabel(month), closed: (nextRows.count || 0) > 0, champion: ranked[0] ? nameOf(ranked[0].member_id) : null, points: ranked[0]?.total_points ?? null };
}

/** The calendar facts of one session day, for a preview or a review. */
export async function sessionContext(admin: SupabaseClient, sessionDate: string, nameOf: (id: string) => string) {
  await loadSessionChanges(admin);
  const month = `${sessionDate.slice(0, 7)}-01`;
  const days = sessionDatesOfMonth(dateFromKey(month)).map(dateKey);
  const index = days.indexOf(sessionDate);
  const moved = movedSessionChangeOn(sessionDate);
  const first = index === 0, last = index >= 0 && index === days.length - 1;
  const previous = first ? await monthOutcome(admin, previousMonthKey(month), nameOf) : null;
  const note = first
    ? `Đây là buổi ĐẦU TIÊN của ${monthLabel(month)}: BXH tháng mới bắt đầu lại từ 0 điểm, ai cũng như nhau.${previous?.champion ? ` ${previous.month.replace(/^t/, "T")} đã khép lại${previous.closed ? "" : " (chờ chốt sổ)"}, vô địch là ${previous.champion}.` : ""}`
    : last
      ? `Đây là buổi CUỐI CÙNG của ${monthLabel(month)}: sau buổi này là biết nhà vô địch tháng.`
      : `Đây là buổi thứ ${index + 1} trong ${days.length} buổi của ${monthLabel(month)}.`;
  return {
    day: dayLabel(sessionDate),
    movedFrom: moved && moved.originalDate !== sessionDate ? dayLabel(moved.originalDate) : null,
    month: monthLabel(month),
    sessionOfMonth: index >= 0 ? index + 1 : null,
    sessionsInMonth: days.length,
    calendarNote: note,
  };
}

/** Today's place in the month, for texts about the month in progress (the title race). */
export async function todayContext(admin: SupabaseClient, nameOf: (id: string) => string) {
  await loadSessionChanges(admin);
  const today = vnToday();
  const month = `${today.slice(0, 7)}-01`;
  const days = sessionDatesOfMonth(dateFromKey(month)).map(dateKey);
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const { data } = await admin.from("play_sessions").select("session_date").eq("status", "completed").gte("session_date", month).lt("session_date", next);
  const played = (data || []).length;
  const previous = await monthOutcome(admin, previousMonthKey(month), nameOf);
  return { today: dayLabel(today), month: monthLabel(month), sessionsPlayed: played, sessionsInMonth: days.length, previousMonth: previous };
}

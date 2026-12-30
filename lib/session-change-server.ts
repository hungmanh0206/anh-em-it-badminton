// «Dời buổi» / «Hủy buổi» / «Hoàn tác»: Admin or Sub-admin moves this week's session to another day, cancels it, or
// takes the change back (in the app through /api/session-change, or by telling the Zalo bot). Server only.
// A change resets the check-in (everyone answers again for the new day); it is refused once numbers are drawn.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSessionChanges } from "@/lib/session-changes-server";
import {
  addDaysKey,
  dateKey,
  DEFAULT_SESSION_TIME,
  moveChoicesFor,
  normalizeSessionDateKey,
  rescheduledOriginalDateKey,
  saturdayOnOrAfterKey,
  sessionChangeFor,
  sessionDayLabel,
  sessionTimeFor,
  targetSessionDateKey,
} from "@/lib/session-dates";
import { ApiError } from "@/lib/supabase-admin";
import { venueReminderLine } from "@/lib/venue-server";
import { postToClubGroup } from "@/lib/zalo-announce";

export type SessionChangeAction =
  | { action: "move"; sessionDate: string; sessionTime?: string | null }
  | { action: "cancel" }
  | { action: "undo" };

const vietnamNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
const isDateKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
// «07:00 – 09:00», also typed as «7:00-9:00» or «17h-19h».
const TIME_PATTERN = /^\s*(\d{1,2})(?::|h)?(\d{2})?\s*[–-]\s*(\d{1,2})(?::|h)?(\d{2})?\s*$/i;

/** «07:00 – 09:00» from what was typed; null when it is not a time range. */
export const parseSessionTime = (value: unknown) => {
  if (value === null || value === undefined || value === "") return DEFAULT_SESSION_TIME;
  const match = String(value).match(TIME_PATTERN);
  if (!match) return null;
  const [, h1, m1 = "00", h2, m2 = "00"] = match;
  const parts = [Number(h1), Number(m1), Number(h2), Number(m2)];
  if (parts[0] > 23 || parts[2] > 23 || parts[1] > 59 || parts[3] > 59 || parts[0] * 60 + parts[1] >= parts[2] * 60 + parts[3]) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(parts[0])}:${pad(parts[1])} – ${pad(parts[2])}:${pad(parts[3])}`;
};

/** Reads a request body into an action; throws the message to show when it is not one. */
export const parseSessionChangeAction = (body: Record<string, unknown>): SessionChangeAction => {
  if (body.action === "cancel" || body.action === "undo") return { action: body.action };
  if (body.action !== "move") throw new ApiError(400, "Chọn dời buổi, hủy buổi hoặc hoàn tác.");
  if (!isDateKey(body.sessionDate)) throw new ApiError(400, "Chọn ngày mới cho buổi chơi.");
  const sessionTime = parseSessionTime(body.sessionTime);
  if (!sessionTime) throw new ApiError(400, "Giờ chơi chưa đúng, ví dụ: 07:00 – 09:00.");
  return { action: "move", sessionDate: body.sessionDate, sessionTime };
};

/** This week's session: its Saturday, the day it is played and its database row (if one exists yet). */
async function comingSession(admin: SupabaseClient) {
  const now = vietnamNow();
  const target = targetSessionDateKey(now);
  const originalDate = rescheduledOriginalDateKey(target) ?? target;
  const playedOn = normalizeSessionDateKey(originalDate);
  const { data, error } = await admin.from("play_sessions").select("id, session_date, status")
    .in("session_date", [...new Set([playedOn, originalDate])]);
  if (error) throw error;
  const rows = (data || []) as { id: string; session_date: string; status: string }[];
  const row = rows.find((session) => session.session_date === playedOn) ?? rows[0] ?? null;
  return { now, originalDate, playedOn, row };
}

/** Refuses once the draw has started: numbers drawn, a schedule or scores. */
async function assertNotStarted(admin: SupabaseClient, sessionId: string, status: string) {
  if (!["draft", "checked_in"].includes(status)) throw new ApiError(409, "Buổi này đã bốc số hoặc đã có lịch thi đấu nên không dời hay hủy được nữa.");
  const [{ count: drawn, error: drawnError }, { count: matches, error: matchesError }] = await Promise.all([
    admin.from("attendances").select("member_id", { count: "exact", head: true }).eq("session_id", sessionId).not("drawn_number", "is", null),
    admin.from("matches").select("id", { count: "exact", head: true }).eq("session_id", sessionId),
  ]);
  if (drawnError) throw drawnError;
  if (matchesError) throw matchesError;
  if (drawn || matches) throw new ApiError(409, "Buổi này đã có người bốc số nên không dời hay hủy được nữa.");
}

/** Puts the session's row on `date` with its check-in emptied, so everyone answers again. */
async function resetSessionTo(admin: SupabaseClient, sessionId: string, date: string) {
  const [{ error: attendanceError }, { error: requestError }] = await Promise.all([
    admin.from("attendances").delete().eq("session_id", sessionId),
    admin.from("attendance_change_requests").delete().eq("session_id", sessionId),
  ]);
  if (attendanceError) throw attendanceError;
  if (requestError) throw requestError;
  const { error } = await admin.from("play_sessions")
    .update({ session_date: date, status: "draft", attendance_confirmed_at: null, draw_open_at: null, schedule_mode: null })
    .eq("id", sessionId);
  if (error) {
    if (/duplicate|unique/i.test(error.message ?? "")) throw new ApiError(409, `Ngày ${sessionDayLabel(date)} đã có một buổi chơi khác.`);
    throw error;
  }
}

const tableError = (error: { message?: string }) => /session_changes|does not exist|schema cache/i.test(error.message ?? "")
  ? new ApiError(409, "Chưa dời / hủy được: Admin cần chạy migration 030 trong Supabase trước.")
  : error;

/** The session's own court (if it had one) goes with it to its new day. */
async function moveVenue(admin: SupabaseClient, from: string, to: string) {
  if (from === to) return;
  const { error } = await admin.from("club_venues").update({ key: to }).eq("key", from);
  if (error && !/club_venues|does not exist|schema cache/i.test(error.message ?? "")) console.error("Session change: court not moved", error.code ?? "unknown");
}

export type SessionChangeResult = { message: string; announcement: string };

/** Moves, cancels or restores this week's session; returns what to tell the person and what to post in the group. */
export async function changeComingSession(admin: SupabaseClient, request: SessionChangeAction, by: string): Promise<SessionChangeResult> {
  // Before migration 030 nothing may be touched: the check-in would be emptied with no change to show for it.
  const probe = await admin.from("session_changes").select("original_date").limit(1);
  if (probe.error) throw tableError(probe.error);
  await loadSessionChanges(admin, true);
  const { now, originalDate, playedOn, row } = await comingSession(admin);
  const existing = sessionChangeFor(originalDate);
  const saturday = sessionDayLabel(originalDate);
  if (row) await assertNotStarted(admin, row.id, row.status);
  const today = dateKey(now);
  // Only a time still to come: a session moved to today must start later than now.
  const startsLater = (date: string, time: string) => {
    if (date !== today) return date > today;
    const [hours, minutes] = time.slice(0, 5).split(":").map(Number);
    return hours * 60 + minutes > now.getHours() * 60 + now.getMinutes();
  };
  let change = request;
  if (change.action === "move") {
    const time = change.sessionTime || DEFAULT_SESSION_TIME;
    if (change.sessionDate === playedOn && time === sessionTimeFor(playedOn)) throw new ApiError(409, `Buổi đang ở ${sessionDayLabel(playedOn)}, ${time} rồi. Chọn ngày hoặc giờ khác.`);
    // Back to its own Saturday at the usual time is no change at all.
    if (change.sessionDate === originalDate && time === DEFAULT_SESSION_TIME) change = { action: "undo" };
  }

  if (change.action === "undo") {
    if (!existing) throw new ApiError(409, `Buổi ${saturday} chưa bị dời hay hủy.`);
    if (!startsLater(originalDate, DEFAULT_SESSION_TIME)) throw new ApiError(409, `${saturday}, ${DEFAULT_SESSION_TIME} đã qua nên không hoàn tác được. Dời buổi sang ngày hoặc giờ khác nếu cần.`);
    if (row) await resetSessionTo(admin, row.id, originalDate);
    await moveVenue(admin, playedOn, originalDate);
    const { error } = await admin.from("session_changes").delete().eq("original_date", originalDate);
    if (error) throw tableError(error);
    await loadSessionChanges(admin, true);
    return {
      message: `Đã hoàn tác: buổi chơi lại vào ${saturday}.`,
      announcement: `Buổi chơi tuần này trở lại ${saturday}, ${DEFAULT_SESSION_TIME} như mọi khi (${existing.kind === "cancelled" ? "không nghỉ nữa" : "không dời nữa"}). Cả nhà điểm danh lại trong app, hoặc nhắc bot «điểm danh» / «không đi được».`,
    };
  }

  if (change.action === "cancel") {
    if (existing?.kind === "cancelled") throw new ApiError(409, `Buổi ${saturday} đã hủy rồi.`);
    if (row) await resetSessionTo(admin, row.id, originalDate);
    await moveVenue(admin, playedOn, originalDate);
    const { error } = await admin.from("session_changes").upsert({
      original_date: originalDate, kind: "cancelled", session_date: null, session_time: null, changed_on: dateKey(now), created_by: by, created_at: new Date().toISOString(),
    });
    if (error) throw tableError(error);
    await loadSessionChanges(admin, true);
    const next = normalizeSessionDateKey(addDaysKey(originalDate, 7));
    return {
      message: `Đã hủy buổi ${saturday}. Tuần này nghỉ.`,
      announcement: `HỦY BUỔI ${saturday.toUpperCase()}: tuần này nghỉ, buổi không tính vào tháng. Hẹn cả nhà buổi sau, ${sessionDayLabel(next)}.`,
    };
  }

  const choices = moveChoicesFor(originalDate, now);
  if (!choices.includes(change.sessionDate)) throw new ApiError(400, `Chỉ dời được sang một ngày từ hôm nay đến trước buổi kế tiếp, không trùng buổi khác.`);
  const sessionTime = change.sessionTime || DEFAULT_SESSION_TIME;
  if (!startsLater(change.sessionDate, sessionTime)) throw new ApiError(400, `${sessionTime} hôm nay đã qua, chọn giờ muộn hơn.`);
  if (existing?.kind === "moved" && existing.sessionDate === change.sessionDate && (existing.sessionTime || DEFAULT_SESSION_TIME) === sessionTime) {
    throw new ApiError(409, `Buổi đã ở ${sessionDayLabel(change.sessionDate)}, ${sessionTime} rồi.`);
  }
  const { data: taken, error: takenError } = await admin.from("play_sessions").select("id").eq("session_date", change.sessionDate).maybeSingle();
  if (takenError) throw takenError;
  if (taken && taken.id !== row?.id) throw new ApiError(409, `Ngày ${sessionDayLabel(change.sessionDate)} đã có một buổi chơi khác.`);

  if (row) await resetSessionTo(admin, row.id, change.sessionDate);
  await moveVenue(admin, playedOn, change.sessionDate);
  const { error } = await admin.from("session_changes").upsert({
    original_date: originalDate,
    kind: "moved",
    session_date: change.sessionDate,
    session_time: sessionTime === DEFAULT_SESSION_TIME ? null : sessionTime,
    changed_on: dateKey(now),
    created_by: by,
    created_at: new Date().toISOString(),
  });
  if (error) {
    // Put the session back where it was so the app and the table agree.
    if (row) await admin.from("play_sessions").update({ session_date: playedOn }).eq("id", row.id);
    await moveVenue(admin, change.sessionDate, playedOn);
    throw tableError(error);
  }
  await loadSessionChanges(admin, true);
  const day = sessionDayLabel(change.sessionDate);
  const venue = await venueReminderLine(admin, change.sessionDate);
  // The same Saturday at another time.
  if (change.sessionDate === originalDate) return {
    message: `Đã đổi giờ buổi ${day} sang ${sessionTime}.`,
    announcement: [
      `ĐỔI GIỜ: buổi ${day} chuyển sang ${sessionTime} (không phải ${DEFAULT_SESSION_TIME} như mọi khi).`,
      "Điểm danh làm lại từ đầu: cả nhà vào app bấm Tham gia / Không tham gia, hoặc nhắc bot «điểm danh» / «không đi được».",
    ].join("\n") + venue,
  };
  return {
    message: `Đã dời buổi sang ${day}, ${sessionTime}.`,
    announcement: [
      `DỜI BUỔI: buổi ${saturday} chuyển sang ${day.toUpperCase()}, ${sessionTime}.`,
      "Điểm danh làm lại từ đầu: cả nhà vào app bấm Tham gia / Không tham gia, hoặc nhắc bot «điểm danh» / «không đi được».",
    ].join("\n") + venue,
  };
}

/** Tells the group; a failed post never fails the change itself. */
export const announceSessionChange = (result: SessionChangeResult) => postToClubGroup(result.announcement);

/** How many must come for a session to be played (the schedule templates start at 5). */
const MIN_PLAYERS = 5;
/** How far back the morning run looks, so a missed run still catches up within the week. */
const UNPLAYED_LOOKBACK_DAYS = 7;

/** A session whose day has passed with too few coming and nothing played (no number drawn, no match): it did not take
 *  place, so it is marked cancelled (out of the month) instead of slipping by as a session of the month. Run by the
 *  morning cron (app/api/zalo/reminder); returns the Saturdays it cancelled, after telling the club group. */
export async function cancelUnplayedSessions(admin: SupabaseClient) {
  const probe = await admin.from("session_changes").select("original_date").limit(1);
  if (probe.error) return [];
  await loadSessionChanges(admin, true);
  const today = dateKey(vietnamNow());
  const cancelled: string[] = [];
  // Every Saturday whose session (moved or not) fell in the last week.
  for (let saturday = saturdayOnOrAfterKey(addDaysKey(today, -UNPLAYED_LOOKBACK_DAYS - 6)); saturday < addDaysKey(today, 7); saturday = addDaysKey(saturday, 7)) {
    const change = sessionChangeFor(saturday);
    if (change?.kind === "cancelled") continue;
    const playedOn = normalizeSessionDateKey(saturday);
    if (playedOn >= today || playedOn < addDaysKey(today, -UNPLAYED_LOOKBACK_DAYS)) continue;
    const { data: rows, error } = await admin.from("play_sessions").select("id, session_date, status").in("session_date", [...new Set([playedOn, saturday])]);
    if (error) throw error;
    const row = (rows || []).find((session) => session.session_date === playedOn) ?? rows?.[0] ?? null;
    if (row) {
      if (!["draft", "checked_in"].includes(row.status)) continue;
      const [{ count: drawn, error: drawnError }, { count: matches, error: matchesError }, { count: going, error: goingError }] = await Promise.all([
        admin.from("attendances").select("member_id", { count: "exact", head: true }).eq("session_id", row.id).not("drawn_number", "is", null),
        admin.from("matches").select("id", { count: "exact", head: true }).eq("session_id", row.id),
        admin.from("attendances").select("member_id", { count: "exact", head: true }).eq("session_id", row.id).eq("choice", "attending"),
      ]);
      if (drawnError) throw drawnError;
      if (matchesError) throw matchesError;
      if (goingError) throw goingError;
      if (drawn || matches || (going ?? 0) >= MIN_PLAYERS) continue;
      await resetSessionTo(admin, row.id, saturday);
    }
    await moveVenue(admin, playedOn, saturday);
    const { error: saveError } = await admin.from("session_changes").upsert({
      original_date: saturday, kind: "cancelled", session_date: null, session_time: null, changed_on: today, created_by: null, created_at: new Date().toISOString(),
    });
    if (saveError) throw saveError;
    cancelled.push(saturday);
    const label = sessionDayLabel(saturday);
    await postToClubGroup(`Buổi ${label}${change ? ` (đã dời sang ${sessionDayLabel(playedOn)}, ${sessionTimeFor(playedOn)})` : ""} đã qua mà chưa đủ ${MIN_PLAYERS} người, không có trận nào: bot ghi là HỦY BUỔI, không tính vào tháng.`)
      .catch((failure) => console.error("Unplayed session: group not told", failure));
  }
  if (cancelled.length) await loadSessionChanges(admin, true);
  return cancelled;
}

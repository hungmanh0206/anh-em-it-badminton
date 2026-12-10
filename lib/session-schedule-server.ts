// Creating a session's schedule from the numbers drawn, shared by the app's «Tạo lịch thi đấu» (POST
// /api/session-status) and the Zalo bot (an admin's «tạo lịch»): everyone attending has drawn a number in their
// Level's range and there is a schedule for that many players, then the session moves to "scheduled".
import type { SupabaseClient } from "@supabase/supabase-js";
import { drawSlotsForLevel, hasScheduleScenario } from "@/lib/draw-reassign";
import { ApiError } from "@/lib/supabase-admin";

type ProfileJoin = { level?: "1" | "2" | number | string | null; is_active?: boolean | null };
type AttendanceWithProfile = { drawn_number: number | null; level_at_time?: "1" | "2" | number | string | null; profiles: ProfileJoin | ProfileJoin[] | null };

const toProfile = (profiles: ProfileJoin | ProfileJoin[] | null) => Array.isArray(profiles) ? profiles[0] : profiles;
const toLevel = (level: ProfileJoin["level"]): 1 | 2 => Number(level) === 1 ? 1 : 2;
const attendanceLevel = (attendance: AttendanceWithProfile): 1 | 2 => toLevel(attendance.level_at_time ?? toProfile(attendance.profiles)?.level);

/** True when this call made the schedule (the session had none yet). */
export async function createSessionSchedule(admin: SupabaseClient, sessionId: string) {
  const [{ data: attendances, error: attendanceError }, { data: sessionRow, error: sessionError }] = await Promise.all([
    admin
      .from("attendances")
      .select("drawn_number, level_at_time, profiles!attendances_member_id_fkey(level, is_active)")
      .eq("session_id", sessionId)
      .eq("choice", "attending"),
    admin.from("play_sessions").select("session_date, status").eq("id", sessionId).maybeSingle(),
  ]);
  if (attendanceError) throw attendanceError;
  if (sessionError) throw sessionError;
  // The schedule follows the rules of this session's date (lib/draw-reassign.js levelRulesFor).
  const sessionDate = sessionRow?.session_date as string | undefined;
  // A member removed after checking in no longer plays, as in the draw and the confirm step.
  const attendanceRows = ((attendances || []) as AttendanceWithProfile[]).filter((attendance) => toProfile(attendance.profiles)?.is_active !== false);
  if (!attendanceRows.length) throw new ApiError(400, "Chưa có thành viên tham gia để tạo lịch.");

  const level1Count = attendanceRows.filter((attendance) => attendanceLevel(attendance) === 1).length;
  const level2Count = attendanceRows.length - level1Count;
  if (!hasScheduleScenario(attendanceRows.length, level1Count, sessionDate)) {
    throw new ApiError(400, `Chưa có mẫu lịch phù hợp cho ${attendanceRows.length} người (${level1Count} Level 1 + ${level2Count} Level 2).`);
  }

  const invalidDraw = attendanceRows.some((attendance) => {
    if (typeof attendance.drawn_number !== "number") return true;
    const level = attendanceLevel(attendance);
    return !drawSlotsForLevel(level, level1Count, level2Count, attendanceRows.length, sessionDate).includes(attendance.drawn_number);
  });
  if (invalidDraw) {
    throw new ApiError(400, attendanceRows.length === 5 ? "Cần tất cả người tham gia chọn số 1–5 trước khi tạo lịch." : "Cần tất cả người tham gia chọn số đúng dải Level hiện tại trước khi tạo lịch.");
  }

  const { error } = await admin.from("play_sessions").update({ status: "scheduled", schedule_mode: "level_based" }).eq("id", sessionId);
  if (error) throw error;
  return !["scheduled", "completed"].includes(String(sessionRow?.status));
}

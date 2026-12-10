// «Xác nhận điểm danh & mở chọn số», shared by the app (POST /api/confirm-attendance) and the Zalo bot (an admin's
// «mở chọn số»): every active member has answered, then the session moves from "draft" to "checked_in".
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/supabase-admin";

type ProfileJoin = { is_active?: boolean | null };
type PendingAttendance = { profiles: ProfileJoin | ProfileJoin[] | null };
const toProfile = (profiles: ProfileJoin | ProfileJoin[] | null) => Array.isArray(profiles) ? profiles[0] : profiles;

/** The session's status afterwards ("checked_in", or the later status it already had), and whether this call opened it. */
export async function openSessionDraw(admin: SupabaseClient, sessionId: string): Promise<{ status: string; opened: boolean }> {
  const [{ data: playSession, error: sessionError }, { data: pendingRows, error: pendingError }] = await Promise.all([
    admin.from("play_sessions").select("id, status").eq("id", sessionId).maybeSingle(),
    admin.from("attendances").select("profiles!attendances_member_id_fkey(is_active)").eq("session_id", sessionId).eq("choice", "pending"),
  ]);
  if (sessionError) throw sessionError;
  if (!playSession) throw new ApiError(404, "Không tìm thấy phiên điểm danh.");
  if (playSession.status !== "draft") return { status: String(playSession.status), opened: false };
  if (pendingError) throw pendingError;

  const hasPendingActiveMember = ((pendingRows || []) as PendingAttendance[]).some((attendance) => toProfile(attendance.profiles)?.is_active);
  if (hasPendingActiveMember) throw new ApiError(400, "Tất cả thành viên đang hoạt động cần phản hồi trước khi mở chọn số.");

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await admin.from("play_sessions")
    .update({ status: "checked_in", attendance_confirmed_at: now, draw_open_at: now })
    .eq("id", sessionId)
    .eq("status", "draft")
    .select("id");
  if (updateError) throw updateError;
  return { status: "checked_in", opened: Boolean(updated?.length) };
}

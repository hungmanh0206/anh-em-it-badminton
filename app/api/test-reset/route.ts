import { playedDayBeforeCreating } from "@/lib/session-changes-server";
import { ApiError, jsonError, requireAdmin } from "@/lib/supabase-admin";
import { normalizeSessionDateKey, rescheduledOriginalDateKey, targetSessionDateKey } from "@/lib/session-dates";
import type { SupabaseClient } from "@supabase/supabase-js";

type Profile = {
  id: string;
  level: "1" | "2";
};

type PlaySession = {
  id: string;
  session_date: string;
};

type Body = {
  sessionDate?: string;
  resetMonthly?: boolean;
};

const vietnamNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
const monthStart = (dateText: string) => {
  const date = new Date(`${dateText}T00:00:00`);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
};
const isDateKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isTestFlowEnabled = () => process.env.ENABLE_TEST_FLOW === "true" || process.env.NEXT_PUBLIC_ENABLE_TEST_FLOW === "true";

async function getOrCreateSession(admin: SupabaseClient, userId: string, sessionDate: string) {
  const normalizedSessionDate = normalizeSessionDateKey(sessionDate);
  const { data: existing, error: existingError } = await admin
    .from("play_sessions")
    .select("id, session_date")
    .eq("session_date", normalizedSessionDate)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return existing as PlaySession;

  const originalDate = rescheduledOriginalDateKey(normalizedSessionDate);
  if (originalDate) {
    const { data: originalSession, error: originalError } = await admin
      .from("play_sessions")
      .select("id, session_date")
      .eq("session_date", originalDate)
      .maybeSingle();
    if (originalError) throw originalError;
    if (originalSession) {
      const { data: movedSession, error: moveError } = await admin
        .from("play_sessions")
        .update({ session_date: normalizedSessionDate })
        .eq("id", originalSession.id)
        .select("id, session_date")
        .single();
      if (!moveError && movedSession) return movedSession as PlaySession;
    }
  }

  // Never a second row for a moved session, nor one for a cancelled week, whatever this server's registry says.
  const playedDay = await playedDayBeforeCreating(admin, normalizedSessionDate);
  if (playedDay === null) throw new ApiError(409, "Buổi tuần này đã hủy.");
  if (playedDay !== normalizedSessionDate) return getOrCreateSession(admin, userId, playedDay);

  const { data: created, error: createError } = await admin
    .from("play_sessions")
    .insert({ session_date: normalizedSessionDate, created_by: userId })
    .select("id, session_date")
    .single();
  if (createError) throw createError;
  return created as PlaySession;
}

async function resetAttendanceRows(admin: SupabaseClient, sessionId: string) {
  const { data: profiles, error: profilesError } = await admin
    .from("profiles")
    .select("id, level")
    .eq("is_active", true);
  if (profilesError) throw profilesError;

  const rows = ((profiles || []) as Profile[]).map((profile) => ({
    session_id: sessionId,
    member_id: profile.id,
    choice: "pending",
    level_at_time: profile.level,
    drawn_number: null,
    responded_at: null,
  }));
  if (!rows.length) return 0;

  const { error: upsertError } = await admin
    .from("attendances")
    .upsert(rows, { onConflict: "session_id,member_id" });
  if (upsertError) throw upsertError;

  const { error: resetError } = await admin
    .from("attendances")
    .update({ choice: "pending", drawn_number: null, responded_at: null })
    .eq("session_id", sessionId);
  if (resetError) throw resetError;

  return rows.length;
}

export async function POST(request: Request) {
  try {
    if (!isTestFlowEnabled()) throw new ApiError(404, "Không tìm thấy chức năng này.");

    const { admin, user } = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as Body;
    const sessionDate = normalizeSessionDateKey(isDateKey(body.sessionDate) ? body.sessionDate : targetSessionDateKey(vietnamNow()));
    const session = await getOrCreateSession(admin, user.id, sessionDate);
    const shouldResetMonthly = body.resetMonthly !== false;

    const [{ error: matchesError }, { error: requestsError }] = await Promise.all([
      admin.from("matches").delete().eq("session_id", session.id),
      admin.from("attendance_change_requests").delete().eq("session_id", session.id),
    ]);
    if (matchesError) throw matchesError;
    if (requestsError) throw requestsError;

    const attendanceRows = await resetAttendanceRows(admin, session.id);

    const { error: sessionError } = await admin
      .from("play_sessions")
      .update({ status: "draft", attendance_confirmed_at: null, draw_open_at: null, schedule_mode: null })
      .eq("id", session.id);
    if (sessionError) throw sessionError;

    if (shouldResetMonthly) {
      const { error: monthlyError } = await admin
        .from("monthly_results")
        .delete()
        .eq("month", monthStart(sessionDate));
      if (monthlyError) throw monthlyError;
    }

    return Response.json({
      ok: true,
      sessionDate,
      status: "draft",
      attendanceRows,
      resetMonthly: shouldResetMonthly,
    });
  } catch (error) {
    return jsonError(error);
  }
}

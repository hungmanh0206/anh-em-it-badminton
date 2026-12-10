// Chốt BXH: closing a month's ranking (final ranks, next month's Levels from ELO, the ELO snapshot, the next month's empty
// ranking). Shared by the app's «Chốt BXH» (POST /api/month-close) and the Zalo bot (the admin's «chốt BXH»).
import { ELO_INITIAL_RATING, ELO_LEVEL_ONE_SIZE } from "@/lib/elo/constants";
import { isMissingEloFeature, snapshotEloMonthIfAvailable } from "@/lib/elo/server";
import { ensureMonthRecap } from "@/lib/month-recap";
import { ApiError } from "@/lib/supabase-admin";
import type { SupabaseClient } from "@supabase/supabase-js";

type Profile = {
  id: string;
  full_name: string;
  level: "1" | "2";
};

type MonthlyRow = {
  id?: string;
  member_id: string;
  rank: number;
  total_points: number;
  points_for: number;
  points_against: number;
  point_diff: number;
  matches_played: number;
  level_next_month: "1" | "2";
  created_at?: string;
};

export const isMonthKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-01$/.test(value);
const toDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const nextMonthKey = (month: string) => {
  const date = new Date(`${month}T00:00:00`);
  return toDateKey(new Date(date.getFullYear(), date.getMonth() + 1, 1));
};
export const finalSaturdayKey = (month: string) => {
  const date = new Date(`${month}T00:00:00`);
  const finalSaturday = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  while (finalSaturday.getDay() !== 6) finalSaturday.setDate(finalSaturday.getDate() - 1);
  return toDateKey(finalSaturday);
};
const emptyMonthlyRow = (month: string, memberId: string, level: "1" | "2") => ({
  month,
  member_id: memberId,
  rank: 999,
  total_points: 0,
  points_for: 0,
  points_against: 0,
  point_diff: 0,
  matches_played: 0,
  level_next_month: level,
});

type EloRatingRow = { member_id: string; elo_rating: number | string | null };

async function loadEloLevelAssignments(admin: SupabaseClient, activeProfiles: Profile[]) {
  const memberIds = activeProfiles.map((profile) => profile.id);
  if (!memberIds.length) return null;

  const { data, error } = await admin
    .from("elo_ratings")
    .select("member_id, elo_rating")
    .in("member_id", memberIds);
  if (error) {
    if (isMissingEloFeature(error)) return null;
    throw error;
  }

  const ratingRows = (data || []) as EloRatingRow[];
  if (!ratingRows.length) return null;

  const ratingByMember = new Map(ratingRows.map((row) => [row.member_id, Number(row.elo_rating ?? ELO_INITIAL_RATING)]));
  return activeProfiles
    .map((profile) => ({
      memberId: profile.id,
      eloRating: ratingByMember.get(profile.id) ?? ELO_INITIAL_RATING,
    }))
    .sort((a, b) => b.eloRating - a.eloRating || a.memberId.localeCompare(b.memberId))
    .map((row, index) => ({
      memberId: row.memberId,
      rank: index + 1,
      nextLevel: index < ELO_LEVEL_ONE_SIZE ? "1" as const : "2" as const,
    }));
}


/** Whether `month` can be closed now, for the bot to say before it asks for a confirmation. */
export async function monthCloseCheck(admin: SupabaseClient, month: string) {
  const nextMonth = nextMonthKey(month);
  const [{ count: nextCount, error: nextError }, { data: finalSession, error: finalError }, { count: rowCount, error: rowError }] = await Promise.all([
    admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", nextMonth),
    admin.from("play_sessions").select("status").eq("session_date", finalSaturdayKey(month)).maybeSingle(),
    admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", month).gt("matches_played", 0),
  ]);
  if (nextError) throw nextError;
  if (finalError) throw finalError;
  if (rowError) throw rowError;
  const closed = (nextCount || 0) > 0;
  const finalSessionCompleted = finalSession?.status === "completed";
  const message = closed ? "Tháng này đã được chốt rồi." : !rowCount ? "Tháng này chưa có trận nào để chốt."
    : !finalSessionCompleted ? `Buổi cuối tháng (${finalSaturdayKey(month).split("-").reverse().join("/")}) chưa hoàn tất nhập điểm nên chưa thể chốt.` : "";
  return { closed, eligible: !closed && Boolean(rowCount) && finalSessionCompleted, message, nextMonth };
}

/** Closes `month`; `recap` writes the month's AI summary and is for after the reply. */
export async function closeMonth(admin: SupabaseClient, month: string) {
  if (!isMonthKey(month)) throw new ApiError(400, "Tháng cần chốt không hợp lệ.");
  const result = await closeMonthRows(admin, month);
  // The month's AI summary; if every AI is busy the nightly cron writes it.
  return { ...result, recap: () => ensureMonthRecap(admin, month).then(() => undefined, (error) => console.error("month recap failed", error)) };
}

async function closeMonthRows(admin: SupabaseClient, month: string) {
    const nextMonth = nextMonthKey(month);

    // All reads are independent, so they run together; the guards below are checked in the original order.
    const [
      { count: existingNextMonthCount, error: existingNextMonthError },
      { data: finalSession, error: finalSessionError },
      { data: profiles, error: profilesError },
      { data: currentRows, error: currentRowsError },
    ] = await Promise.all([
      admin.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", nextMonth),
      admin.from("play_sessions").select("id, status").eq("session_date", finalSaturdayKey(month)).maybeSingle(),
      admin.from("profiles").select("id, full_name, level").eq("is_active", true),
      admin.from("monthly_results").select("id, member_id, rank, total_points, points_for, points_against, point_diff, matches_played, level_next_month, created_at").eq("month", month),
    ]);
    if (existingNextMonthError) throw existingNextMonthError;
    if ((existingNextMonthCount || 0) > 0) {
      return { alreadyClosed: true as const, month, nextMonth, memberCount: 0 };
    }
    if (finalSessionError) throw finalSessionError;
    if (finalSession?.status !== "completed") {
      throw new ApiError(400, "Buổi cuối tháng chưa hoàn tất nhập điểm nên chưa thể chốt BXH.");
    }
    if (profilesError) throw profilesError;
    if (currentRowsError) throw currentRowsError;

    const activeProfiles = (profiles || []) as Profile[];
    if (!activeProfiles.length) throw new ApiError(400, "Chưa có thành viên hoạt động để tạo BXH tháng mới.");

    const rowsByMember = new Map(((currentRows || []) as MonthlyRow[]).map((row) => [row.member_id, row]));
    const missingRows = activeProfiles
      .filter((profile) => !rowsByMember.has(profile.id))
      .map((profile) => emptyMonthlyRow(month, profile.id, profile.level));
    if (missingRows.length) {
      const { error: insertMissingError } = await admin.from("monthly_results").insert(missingRows);
      if (insertMissingError) throw insertMissingError;
    }

    const normalizedRows: MonthlyRow[] = activeProfiles.map((profile) => rowsByMember.get(profile.id) || {
      member_id: profile.id,
      rank: 999,
      total_points: 0,
      points_for: 0,
      points_against: 0,
      point_diff: 0,
      matches_played: 0,
      level_next_month: profile.level,
      created_at: profile.full_name,
    });
    if (!normalizedRows.some((row) => row.matches_played > 0)) {
      throw new ApiError(400, "BXH tháng này chưa có trận nào để chốt.");
    }

    const sortedRows = [...normalizedRows].sort((a, b) =>
      b.total_points - a.total_points ||
      b.point_diff - a.point_diff ||
      b.points_for - a.points_for ||
      a.matches_played - b.matches_played ||
      String(a.created_at || "").localeCompare(String(b.created_at || ""))
    );
    const monthlyRankByMember = new Map(sortedRows.map((row, index) => [row.member_id, index + 1] as const));
    const eloAssignments = await loadEloLevelAssignments(admin, activeProfiles);
    const eloLevelByMember = new Map((eloAssignments ?? activeProfiles.map((profile) => ({ memberId: profile.id, nextLevel: profile.level }))).map((assignment) => [assignment.memberId, assignment.nextLevel] as const));
    const assignments = activeProfiles.map((profile) => ({
      memberId: profile.id,
      rank: monthlyRankByMember.get(profile.id) ?? 999,
      nextLevel: eloLevelByMember.get(profile.id) ?? profile.level,
    }));

    const assignmentUpdates = await Promise.all(assignments.flatMap((assignment) => [
      admin
        .from("monthly_results")
        .update({ rank: assignment.rank, level_next_month: assignment.nextLevel })
        .eq("month", month)
        .eq("member_id", assignment.memberId),
      admin
        .from("profiles")
        .update({ level: assignment.nextLevel })
        .eq("id", assignment.memberId),
    ]));
    const failedAssignment = assignmentUpdates.find((result) => result.error);
    if (failedAssignment?.error) throw failedAssignment.error;

    await snapshotEloMonthIfAvailable(admin, month);

    const nextMonthRows = assignments.map((assignment) => emptyMonthlyRow(nextMonth, assignment.memberId, assignment.nextLevel));
    const { error: createNextMonthError } = await admin
      .from("monthly_results")
      .upsert(nextMonthRows, { onConflict: "month,member_id" });
    if (createNextMonthError) throw createNextMonthError;

    return { alreadyClosed: false as const, month, nextMonth, memberCount: assignments.length };
}

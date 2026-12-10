// Saving one match's score, shared by the app (POST /api/match-result) and the Zalo bot (an admin's «trận 3 21-15»),
// so both go through the same checks: an open schedule, four different drawn players, no draw, an unclosed month.
import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshAiAfterScores } from "@/lib/ai-refresh";
import { recalculateEloIfAvailable } from "@/lib/elo/server";
import { CLOSED_MONTH_ERROR, isMonthClosed, monthStart, NOT_OPEN_ERROR, syncMonthlyResults, syncSessionStatus } from "@/lib/match-result";
import { isValidScore } from "@/lib/score-input";
import { ApiError } from "@/lib/supabase-admin";

export type MatchScore = {
  sessionId?: string;
  matchNo?: number;
  matchType?: string;
  teamA?: number[];
  teamB?: number[];
  scoreA?: number;
  scoreB?: number;
  totalMatches?: number;
};

export async function saveMatchScore(admin: SupabaseClient, body: MatchScore) {
  if (!body.sessionId || !Number.isInteger(body.matchNo) || !Array.isArray(body.teamA) || !Array.isArray(body.teamB)) {
    throw new ApiError(400, "Thiếu dữ liệu trận đấu.");
  }
  if (body.teamA.length !== 2 || body.teamB.length !== 2) throw new ApiError(400, "Mỗi đội phải có đúng 2 người.");
  if (!isValidScore(body.scoreA) || !isValidScore(body.scoreB)) throw new ApiError(400, "Điểm chỉ gồm số, tối đa 2 chữ số.");
  if (body.scoreA === body.scoreB) throw new ApiError(400, "Kết quả không được hòa.");
  const scoreA = Number(body.scoreA);
  const scoreB = Number(body.scoreB);

  const allSlots = [...body.teamA, ...body.teamB];
  if (new Set(allSlots).size !== 4) throw new ApiError(400, "Một trận không được lặp người chơi.");

  const [{ data: playSession, error: sessionError }, { data: attendances, error: attendanceError }] = await Promise.all([
    admin.from("play_sessions").select("id, session_date, status").eq("id", body.sessionId).single(),
    admin.from("attendances").select("member_id, drawn_number").eq("session_id", body.sessionId).in("drawn_number", allSlots),
  ]);
  if (sessionError) throw sessionError;
  if (attendanceError) throw attendanceError;
  if (!playSession) throw new ApiError(404, "Không tìm thấy buổi chơi.");
  // Scores are only accepted once an admin has confirmed the schedule for this session.
  if (!["scheduled", "completed"].includes(String(playSession.status))) throw new ApiError(400, NOT_OPEN_ERROR);

  const slotToMember = new Map((attendances || []).map((attendance) => [attendance.drawn_number, attendance.member_id]));
  const teamAIds = body.teamA.map((slot) => slotToMember.get(slot));
  const teamBIds = body.teamB.map((slot) => slotToMember.get(slot));
  if (teamAIds.some((id) => !id) || teamBIds.some((id) => !id)) throw new ApiError(400, "Một số trong lịch chưa có người bốc tương ứng.");

  if (await isMonthClosed(admin, playSession.session_date)) throw new ApiError(400, CLOSED_MONTH_ERROR);

  const { error: upsertError } = await admin.from("matches").upsert({
    session_id: body.sessionId,
    match_no: body.matchNo,
    match_type: body.matchType || null,
    team_a: teamAIds,
    team_b: teamBIds,
    score_a: scoreA,
    score_b: scoreB,
  }, { onConflict: "session_id,match_no" });
  if (upsertError) throw upsertError;

  await syncMonthlyResults(admin, monthStart(playSession.session_date));
  // ELO replays from the matches table, which is already written, so it can run alongside the status update.
  const [completed, eloUpdated] = await Promise.all([syncSessionStatus(admin, body.sessionId, body.totalMatches), recalculateEloIfAvailable(admin)]);

  // For after the reply: the words after this match, then (once the scores entered alongside it are in) the session's
  // review when every match has a score, the month's summary, the players' form, the title race and the badge lines.
  const refreshAi = () => refreshAiAfterScores(admin, { sessionId: body.sessionId!, match: { matchNo: body.matchNo!, teamA: teamAIds as string[], teamB: teamBIds as string[] } });

  // The score that completed the session (not one fixed in an already completed session) is worth telling the group.
  const justCompleted = completed && playSession.status !== "completed";

  return { completed, justCompleted, eloUpdated, refreshAi };
}

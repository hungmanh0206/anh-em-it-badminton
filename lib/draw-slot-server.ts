import { ApiError } from "@/lib/supabase-admin";
import { drawSlotsForLevel, hasScheduleScenario, isDrawSlotValid } from "@/lib/draw-reassign";

import type { SupabaseClient } from "@supabase/supabase-js";

type ProfileJoin = {
  id?: string | null;
  username?: string | null;
  full_name?: string | null;
  level?: "1" | "2" | number | string | null;
  is_active?: boolean | null;
};

type AttendanceWithProfile = {
  member_id: string;
  choice: "pending" | "attending" | "absent";
  drawn_number: number | null;
  level_at_time?: "1" | "2" | number | string | null;
  profiles: ProfileJoin | ProfileJoin[] | null;
};

const openDrawStatuses = new Set(["checked_in", "drawn", "scheduled", "completed"]);

const toProfile = (profiles: ProfileJoin | ProfileJoin[] | null) => Array.isArray(profiles) ? profiles[0] : profiles;
const toLevel = (level: ProfileJoin["level"]): 1 | 2 => Number(level) === 1 ? 1 : 2;
const attendanceLevel = (attendance: AttendanceWithProfile): 1 | 2 =>
  toLevel(attendance.level_at_time ?? toProfile(attendance.profiles)?.level);

const pickRandom = (items: number[]) => items[Math.floor(Math.random() * items.length)];

export async function drawMemberSlot(admin: SupabaseClient, memberId: string, memberLevel: ProfileJoin["level"], sessionId: string) {
  const readAttendances = () => admin
    .from("attendances")
    .select("member_id, choice, drawn_number, level_at_time, profiles!attendances_member_id_fkey(id, username, full_name, level, is_active)")
    .eq("session_id", sessionId);
  // The first attendance read starts together with the session check; retries read again.
  const [{ data: sessionRow, error: sessionError }, firstAttendanceRead] = await Promise.all([
    admin.from("play_sessions").select("status, session_date").eq("id", sessionId).single(),
    readAttendances(),
  ]);
  if (sessionError) throw sessionError;
  const sessionStatus = String(sessionRow?.status || "");
  // Draw numbers follow the rules of this session's date (lib/draw-reassign.js levelRulesFor).
  const sessionDate = sessionRow?.session_date as string | undefined;
  if (!openDrawStatuses.has(sessionStatus)) {
    throw new ApiError(400, "Bước chọn số chưa được mở cho buổi này.");
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data, error } = attempt === 0 ? firstAttendanceRead : await readAttendances();
    if (error) throw error;

    const attendances = (data || []) as AttendanceWithProfile[];
    const selfAttendance = attendances.find((attendance) => attendance.member_id === memberId);
    if (!selfAttendance) throw new ApiError(404, "Không tìm thấy điểm danh của bạn trong buổi này.");
    if (selfAttendance.choice !== "attending") {
      throw new ApiError(400, "Bạn cần điểm danh tham gia trước khi chọn số.");
    }

    // A member removed after checking in no longer plays, as in the confirm step and the reassignment plan.
    const attendingRows = attendances.filter((attendance) => attendance.choice === "attending" && toProfile(attendance.profiles)?.is_active !== false);
    const participantCount = attendingRows.length;
    const level1Count = attendingRows.filter((attendance) => attendanceLevel(attendance) === 1).length;
    const level2Count = attendingRows.length - level1Count;
    if (!hasScheduleScenario(participantCount, level1Count, sessionDate)) {
      throw new ApiError(400, participantCount < 5 ? "Cần tối thiểu 5 người tham gia để mở chọn số." : `Chưa có mẫu lịch phù hợp cho ${participantCount} người (${level1Count} Level 1 + ${level2Count} Level 2).`);
    }
    const selfLevel = toLevel(selfAttendance.level_at_time ?? toProfile(selfAttendance.profiles)?.level ?? memberLevel);
    const pool = drawSlotsForLevel(selfLevel, level1Count, level2Count, participantCount, sessionDate);
    if (!pool.length) throw new ApiError(400, "Không có dải số phù hợp với Level của bạn trong buổi này.");

    const inactiveMemberIdsWithStaleSlots = attendances
      .filter((attendance) => (attendance.choice !== "attending" || toProfile(attendance.profiles)?.is_active === false) && typeof attendance.drawn_number === "number")
      .map((attendance) => attendance.member_id);
    const invalidMemberIds = attendingRows
      .filter((attendance) => typeof attendance.drawn_number === "number")
      .filter((attendance) => {
        const savedLevel = attendanceLevel(attendance);
        return !isDrawSlotValid(savedLevel, Number(attendance.drawn_number), level1Count, level2Count, participantCount, sessionDate);
      })
      .map((attendance) => attendance.member_id);
    const memberIdsToClear = [...new Set([...inactiveMemberIdsWithStaleSlots, ...invalidMemberIds])];

    if (memberIdsToClear.length) {
      const { error: clearError } = await admin
        .from("attendances")
        .update({ drawn_number: null })
        .eq("session_id", sessionId)
        .in("member_id", memberIdsToClear);
      if (clearError) throw clearError;
      continue;
    }

    if (typeof selfAttendance.drawn_number === "number" && pool.includes(selfAttendance.drawn_number)) {
      return { drawnNumber: selfAttendance.drawn_number, level: selfLevel, pool, autoAssigned: true, alreadyDrawn: true };
    }

    const usedSlots = new Set(attendingRows
      .filter((attendance) => attendance.member_id !== memberId)
      .map((attendance) => attendance.drawn_number)
      .filter((slot): slot is number => typeof slot === "number"));
    const available = pool.filter((slot) => !usedSlots.has(slot));
    if (!available.length) throw new ApiError(409, "Không còn số trống trong dải Level của bạn.");

    const autoAssigned = available.length === 1;
    const selected = autoAssigned ? available[0] : pickRandom(available);
    const { data: updatedAttendance, error: updateError } = await admin
      .from("attendances")
      .update({ drawn_number: selected, level_at_time: String(selfLevel) })
      .eq("session_id", sessionId)
      .eq("member_id", memberId)
      .eq("choice", "attending")
      .is("drawn_number", null)
      .select("drawn_number")
      .maybeSingle();

    if (updateError) {
      const message = updateError.message.toLowerCase();
      if (message.includes("duplicate") || message.includes("unique")) continue;
      throw updateError;
    }

    if (!updatedAttendance) continue;

    const { data: latest, error: latestError } = await readAttendances();
    if (latestError) throw latestError;
    const normalizedRows = ((latest ?? []) as AttendanceWithProfile[])
      .filter((attendance) => attendance.choice === "attending" && toProfile(attendance.profiles)?.is_active !== false);
    const everyoneHasValidSlot = normalizedRows.length === participantCount && normalizedRows.every((attendance) => {
      const savedLevel = attendanceLevel(attendance);
      return typeof attendance.drawn_number === "number" && isDrawSlotValid(savedLevel, attendance.drawn_number, level1Count, level2Count, participantCount, sessionDate);
    });
    if (everyoneHasValidSlot) {
      const { error: statusError } = await admin
        .from("play_sessions")
        .update({ status: "drawn" })
        .eq("id", sessionId)
        .eq("status", "checked_in");
      if (statusError) throw statusError;
    }

    return { drawnNumber: Number(updatedAttendance.drawn_number), level: selfLevel, pool, autoAssigned, alreadyDrawn: false };
  }

  throw new ApiError(409, "Có người vừa bốc cùng lúc. Bạn thử lại một lần nữa nhé.");
}

/** «Chốt điểm danh» from the bot: a number for every member going who has none yet, one after another with the same
 *  rules and Level ranges as a member's own draw (the app's wheel is unchanged and still works alongside). Returns every
 *  member going with their number, in number order, and how many the bot drew now. */
export async function drawForEveryone(admin: SupabaseClient, sessionId: string) {
  const readGoing = async () => {
    const { data, error } = await admin
      .from("attendances")
      .select("member_id, choice, drawn_number, level_at_time, profiles!attendances_member_id_fkey(id, username, full_name, level, is_active)")
      .eq("session_id", sessionId)
      .eq("choice", "attending");
    if (error) throw error;
    return ((data || []) as AttendanceWithProfile[]).filter((row) => toProfile(row.profiles)?.is_active !== false);
  };
  let drawnNow = 0;
  let going = await readGoing();
  // A draw can clear a number that no longer fits (a Level changed), so a second pass gives those members theirs.
  for (let pass = 0; pass < 3 && going.some((row) => typeof row.drawn_number !== "number"); pass += 1) {
    for (const row of going) {
      if (typeof row.drawn_number === "number") continue;
      const result = await drawMemberSlot(admin, row.member_id, toProfile(row.profiles)?.level ?? null, sessionId);
      if (!result.alreadyDrawn) drawnNow += 1;
    }
    going = await readGoing();
  }
  const members = going
    .map((row) => ({ name: String(toProfile(row.profiles)?.full_name || toProfile(row.profiles)?.username || ""), level: attendanceLevel(row), number: row.drawn_number }))
    .sort((a, b) => (a.number ?? 999) - (b.number ?? 999));
  return { members, drawnNow };
}

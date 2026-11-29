import { ELO_LEVEL_ONE_SIZE } from "./elo/constants.js";

// Draw and schedule rules, by session date. Sessions before LEVEL_RULES_FROM keep the rules they were played
// under (top 4 ELO = Level 1, Level 2 draws from 5), so nothing about them changes; from that session on Level 1
// is the top 6 ELO and Level 2 draws from 7. In both, each Level gets one number per attending member, from the
// first number of that Level up, so the numbers missing are always the last ones of each Level
// (6 Level 1 draw 1–6; with one away, there is no 6).
export const LEVEL_RULES_FROM = "2026-12-05";

const LEGACY_RULES = {
  levelTwoFirstSlot: 5,
  // Level 1 counts that have a schedule, per number of attending members (5 attendees play without Levels).
  level1CountsByParticipants: new Map([
    [5, [0, 1, 2, 3, 4, 5]],
    [6, [0, 1, 2, 3, 4]],
    [7, [0, 1, 2, 3, 4]],
    [8, [0, 1, 2, 3, 4]],
    [9, [1, 2, 3, 4]],
    [10, [2, 3, 4]],
    [11, [3, 4]],
    [12, [4]],
  ]),
};

const CURRENT_RULES = {
  levelTwoFirstSlot: ELO_LEVEL_ONE_SIZE + 1,
  // At most 6 Level 1; Level 2 is 4 in a club of 10, and 5 / 6 once the club has 11 / 12 members (those schedules
  // stay hidden in the library until then).
  level1CountsByParticipants: new Map([
    [5, [0, 1, 2, 3, 4, 5]],
    [6, [0, 1, 2, 3, 4, 5, 6]],
    [7, [1, 2, 3, 4, 5, 6]],
    [8, [2, 3, 4, 5, 6]],
    [9, [3, 4, 5, 6]],
    [10, [4, 5, 6]],
    [11, [5, 6]],
    [12, [6]],
  ]),
};

// No date (e.g. the schedule library) means the current rules.
export const levelRulesFor = (sessionDate) =>
  sessionDate && String(sessionDate) < LEVEL_RULES_FROM ? LEGACY_RULES : CURRENT_RULES;

export const LEVEL_TWO_FIRST_SLOT = CURRENT_RULES.levelTwoFirstSlot;
export const levelTwoFirstSlotFor = (sessionDate) => levelRulesFor(sessionDate).levelTwoFirstSlot;

export const toDrawLevel = (level) => Number(level) === 1 ? 1 : 2;

export const hasScheduleScenario = (participantCount, level1Count, sessionDate) =>
  levelRulesFor(sessionDate).level1CountsByParticipants.get(participantCount)?.includes(level1Count) ?? false;

export const drawSlotsForLevel = (level, level1Count, level2Count, participantCount = level1Count + level2Count, sessionDate) => {
  if (participantCount === 5) return [1, 2, 3, 4, 5];
  const count = Math.max(0, level === 1 ? level1Count : level2Count);
  const start = level === 1 ? 1 : levelTwoFirstSlotFor(sessionDate);
  return Array.from({ length: count }, (_, index) => start + index);
};

export const isDrawSlotValid = (level, slot, level1Count, level2Count, participantCount = level1Count + level2Count, sessionDate) =>
  drawSlotsForLevel(level, level1Count, level2Count, participantCount, sessionDate).includes(slot);

const shuffle = (items, random = Math.random) => {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
};

const assignFromPool = (rows, pool, random) => {
  const shuffledSlots = shuffle(pool, random);
  return rows.map((row, index) => ({
    memberId: row.memberId,
    level: row.level,
    drawnNumber: shuffledSlots[index],
  }));
};

/**
 * @param {any[]} rows
 * @param {{ assignAll?: boolean, random?: () => number, sessionDate?: string }} [options] sessionDate picks the draw rules (levelRulesFor).
 */
export function buildDrawReassignmentPlan(rows, options = {}) {
  const { assignAll = false, random = Math.random, sessionDate } = options;
  const normalizedRows = rows.map((row) => ({
    ...row,
    level: toDrawLevel(row.level),
    drawnNumber: typeof row.drawnNumber === "number" ? row.drawnNumber : null,
    isActive: row.isActive !== false,
  }));
  const activeRows = normalizedRows.filter((row) => row.isActive);
  const attendingRows = activeRows.filter((row) => row.choice === "attending");
  const participantCount = attendingRows.length;
  const level1Count = attendingRows.filter((row) => row.level === 1).length;
  const level2Count = participantCount - level1Count;
  const canOpenDraw = hasScheduleScenario(participantCount, level1Count, sessionDate);

  if (!canOpenDraw) {
    return {
      canOpenDraw: false,
      participantCount,
      level1Count,
      level2Count,
      clearMemberIds: normalizedRows.filter((row) => row.drawnNumber !== null).map((row) => row.memberId),
      assignments: [],
      allDrawn: false,
    };
  }

  const rowsToAssign = attendingRows.filter((row) => assignAll || row.drawnNumber !== null);
  const rowsToAssignIds = new Set(rowsToAssign.map((row) => row.memberId));
  const clearMemberIds = normalizedRows
    .filter((row) => row.drawnNumber !== null && (!row.isActive || row.choice !== "attending" || rowsToAssignIds.has(row.memberId)))
    .map((row) => row.memberId);

  const assignments = participantCount === 5
    ? assignFromPool(rowsToAssign, [1, 2, 3, 4, 5], random)
    : [
      ...assignFromPool(rowsToAssign.filter((row) => row.level === 1), drawSlotsForLevel(1, level1Count, level2Count, participantCount, sessionDate), random),
      ...assignFromPool(rowsToAssign.filter((row) => row.level === 2), drawSlotsForLevel(2, level1Count, level2Count, participantCount, sessionDate), random),
    ];
  const assignmentByMember = new Map(assignments.map((assignment) => [assignment.memberId, assignment.drawnNumber]));
  const allDrawn = attendingRows.every((row) => {
    const assignedSlot = assignmentByMember.get(row.memberId);
    if (typeof assignedSlot === "number") return isDrawSlotValid(row.level, assignedSlot, level1Count, level2Count, participantCount, sessionDate);
    return row.drawnNumber !== null && isDrawSlotValid(row.level, row.drawnNumber, level1Count, level2Count, participantCount, sessionDate);
  });

  return {
    canOpenDraw: true,
    participantCount,
    level1Count,
    level2Count,
    clearMemberIds,
    assignments,
    allDrawn,
  };
}

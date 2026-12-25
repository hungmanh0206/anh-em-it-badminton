import { LEVEL_TWO_FIRST_SLOT, levelTwoFirstSlotFor } from "@/lib/draw-reassign";
import { reorderMatchesForRest } from "@/lib/schedule-reorder";

export const scheduleParticipants = [5, 6, 7, 8, 9, 10, 11, 12] as const;
export type ParticipantCount = typeof scheduleParticipants[number];
type MatchPattern = readonly [number, number, number, number, string?];
export type ScheduleMatch = { teamA: readonly [number, number]; teamB: readonly [number, number]; type: string };
export type ScheduleScenario = { id: string; participantCount: ParticipantCount; level1Count: number; level2Count: number; title: string; subtitle: string; badge: string; note: string; matches: ScheduleMatch[]; relaxedReason?: string };
const LEGACY_FIRST_SLOT = levelTwoFirstSlotFor("2000-01-01");
export const slotLevel = (no: number, levelTwoFirstSlot = LEVEL_TWO_FIRST_SLOT): 1 | 2 => no < levelTwoFirstSlot ? 1 : 2;
const matchTypeLabel = (team: readonly [number, number], levelTwoFirstSlot: number) => team.every((no) => slotLevel(no, levelTwoFirstSlot) === 1) ? "L1 + L1" : team.every((no) => slotLevel(no, levelTwoFirstSlot) === 2) ? "L2 + L2" : "L1 + L2";
const schedule = (patterns: MatchPattern[], levelTwoFirstSlot = LEVEL_TWO_FIRST_SLOT) => patterns.map(([a1, a2, b1, b2, type]) => {
  const teamA = [a1, a2] as const;
  const teamB = [b1, b2] as const;
  const teamALabel = matchTypeLabel(teamA, levelTwoFirstSlot);
  const teamBLabel = matchTypeLabel(teamB, levelTwoFirstSlot);
  return { teamA, teamB, type: type ?? (teamALabel === teamBLabel ? teamALabel : "LINH HOẠT") };
});
const relaxedOneLevel1 = "Lịch linh hoạt: chỉ có 1 thành viên Level 1 nên các trận của người này không áp dụng rule cân Level; vẫn giữ mỗi người 4 trận và không lặp đồng đội.";
const relaxedOneLevel2 = "Lịch linh hoạt: chỉ có 1 thành viên Level 2 nên các trận của người này không áp dụng rule cân Level; vẫn giữ mỗi người 4 trận và không lặp đồng đội.";
const relaxedThreeThree = "Lịch linh hoạt: 3 Level 1 + 3 Level 2 ưu tiên không lặp đồng đội; 4 trận cho cặp Level 1 + Level 1 hoặc Level 2 + Level 2 gặp cặp Level 1 + Level 2, không có trận Level 1 + Level 1 gặp Level 2 + Level 2.";
const makeScheduleScenario = (participantCount: ParticipantCount, level1Count: number, matches: ScheduleMatch[], relaxedReason?: string): ScheduleScenario => {
  const level2Count = participantCount - level1Count;
  const isOpenFive = participantCount === 5;
  return {
    id: isOpenFive ? "5-players-open" : `${participantCount}-players-${level1Count}-l1-${level2Count}-l2`,
    participantCount,
    level1Count,
    level2Count,
    title: isOpenFive ? "5 người · không phân Level" : `${participantCount} người · ${level1Count} Level 1 + ${level2Count} Level 2`,
    subtitle: `${matches.length} trận`,
    badge: isOpenFive ? "1–5" : `${level1Count}L1 + ${level2Count}L2`,
    note: isOpenFive ? "Áp dụng khi buổi chơi có đúng 5 thành viên tham gia; tất cả chọn số 1–5, không phân Level." : relaxedReason ?? `Áp dụng khi buổi chơi có ${level1Count} thành viên Level 1 và ${level2Count} thành viên Level 2.`,
    matches: reorderMatchesForRest(matches),
    relaxedReason,
  };
};
// Sessions from LEVEL_RULES_FROM on, and the schedule library: top 6 ELO = Level 1, Level 2 draws from 7.
export const scheduleScenarios: ScheduleScenario[] = [
  makeScheduleScenario(5, 0, schedule([[2, 3, 4, 5, "MỞ"], [1, 4, 3, 5, "MỞ"], [1, 5, 2, 4, "MỞ"], [1, 3, 2, 5, "MỞ"], [1, 2, 3, 4, "MỞ"]])),
  makeScheduleScenario(6, 2, schedule([[7, 8, 9, 10], [1, 7, 2, 8], [1, 9, 2, 10], [7, 9, 8, 10], [2, 7, 1, 8], [2, 9, 1, 10]])),
  makeScheduleScenario(6, 3, schedule([[7, 8, 1, 9], [7, 9, 2, 8], [1, 7, 3, 8], [2, 7, 3, 9], [1, 8, 2, 3], [2, 9, 1, 3]]), relaxedThreeThree),
  makeScheduleScenario(6, 4, schedule([[1, 7, 2, 8], [3, 7, 4, 8], [1, 2, 3, 4], [2, 7, 1, 8], [4, 7, 3, 8], [1, 3, 2, 4]])),
  makeScheduleScenario(6, 5, schedule([[1, 7, 2, 3], [2, 7, 4, 5], [1, 4, 3, 5], [4, 7, 1, 3], [3, 7, 2, 5], [1, 5, 2, 4]]), relaxedOneLevel2),
  makeScheduleScenario(6, 6, schedule([[1, 2, 3, 4], [1, 3, 5, 6], [1, 5, 2, 4], [3, 6, 4, 5], [1, 6, 2, 3], [2, 5, 4, 6]])),
  makeScheduleScenario(7, 3, schedule([[7, 8, 9, 10], [1, 7, 2, 8], [1, 9, 3, 10], [2, 7, 3, 8], [3, 7, 1, 10], [1, 8, 2, 9], [3, 9, 2, 10]])),
  makeScheduleScenario(7, 4, schedule([[1, 7, 2, 8], [3, 7, 4, 9], [1, 8, 2, 9], [2, 7, 3, 9], [4, 7, 3, 8], [4, 8, 1, 9], [1, 2, 3, 4]])),
  makeScheduleScenario(7, 5, schedule([[1, 8, 3, 7], [2, 3, 4, 5], [1, 7, 4, 8], [1, 3, 2, 5], [2, 8, 4, 7], [1, 4, 3, 5], [2, 7, 5, 8]])),
  makeScheduleScenario(7, 6, schedule([[1, 7, 2, 3], [2, 7, 4, 5], [1, 3, 5, 6], [4, 7, 1, 6], [2, 5, 4, 6], [3, 7, 2, 4], [1, 5, 3, 6]]), relaxedOneLevel2),
  makeScheduleScenario(8, 4, schedule([[7, 8, 9, 10], [7, 9, 8, 10], [1, 7, 2, 8], [2, 7, 4, 9], [1, 8, 3, 10], [3, 9, 4, 10], [1, 2, 3, 4], [1, 3, 2, 4]])),
  makeScheduleScenario(8, 5, schedule([[2, 7, 5, 8], [3, 7, 4, 9], [4, 8, 5, 9], [1, 2, 3, 4], [4, 7, 1, 8], [5, 7, 2, 9], [3, 8, 1, 9], [1, 3, 2, 5]])),
  makeScheduleScenario(8, 6, schedule([[1, 4, 3, 6], [2, 7, 5, 8], [1, 5, 4, 6], [2, 8, 3, 7], [1, 6, 2, 5], [3, 8, 4, 7], [2, 3, 5, 6], [1, 7, 4, 8]])),
  makeScheduleScenario(9, 5, schedule([[7, 8, 9, 10], [7, 9, 8, 10], [2, 7, 5, 8], [1, 7, 2, 9], [3, 8, 4, 10], [4, 9, 5, 10], [1, 2, 3, 4], [1, 3, 2, 5], [1, 4, 3, 5]])),
  makeScheduleScenario(9, 6, schedule([[2, 7, 6, 8], [3, 7, 4, 9], [4, 8, 6, 9], [1, 2, 3, 4], [6, 7, 5, 9], [1, 7, 2, 8], [1, 3, 5, 6], [5, 8, 3, 9], [1, 5, 2, 4]])),
  makeScheduleScenario(10, 6, schedule([[7, 9, 8, 10], [7, 10, 8, 9], [1, 7, 4, 9], [4, 8, 5, 9], [2, 8, 3, 10], [3, 7, 6, 10], [1, 4, 2, 5], [2, 3, 5, 6], [1, 6, 4, 5], [1, 2, 3, 6]])),
  // Only reachable once the club has 11 members (6 Level 1 + 5 Level 2). The first four are the legacy schedules of the
  // same Level mix, with the Level 2 numbers moved up by 2; 10 people 5 + 5 and 11 people 6 + 5 are new.
  makeScheduleScenario(6, 1, schedule([[1,  7,  8,  9],  [1,  8,  10,  11],  [7,  10,  9,  11],  [1,  10,  7,  9],  [1,  9,  8,  11],  [7,  11,  8,  10]]), relaxedOneLevel1),
  makeScheduleScenario(7, 2, schedule([[1, 11, 2, 9], [7, 8, 10, 11], [1, 9, 2, 10], [7, 9, 8, 11], [1, 10, 2, 7], [8, 10, 9, 11], [1, 7, 2, 8]])),
  makeScheduleScenario(8, 3, schedule([[1,  8,  2,  11],  [1,  9,  3,  10],  [2,  10,  3,  11],  [7,  8,  9,  10],  [1,  10,  2,  7],  [1,  11,  3,  8],  [2,  9,  3,  7],  [7,  9,  8,  11]])),
  makeScheduleScenario(9, 4, schedule([[1,  2,  3,  4],  [1,  3,  2,  4],  [1,  8,  2,  11],  [1,  7,  3,  8],  [2,  9,  4,  10],  [3,  10,  4,  11],  [7,  8,  9,  10],  [7,  9,  8,  11],  [7,  10,  9,  11]])),
  // 10 people 5 + 5 with nobody on two matches in a row is only possible with every match Level 1 + Level 2 against
  // Level 1 + Level 2 (a Level 1 + Level 1 match leaves only one Level 1 free for the next match).
  makeScheduleScenario(10, 5, schedule([[1,  8,  2,  9],  [3,  7,  4,  10],  [1,  9,  5,  11],  [2,  8,  3,  10],  [1,  11,  5,  7],  [2,  10,  4,  9],  [1,  7,  3,  11],  [4,  8,  5,  10],  [2,  7,  3,  9],  [4,  11,  5,  8]])),
  makeScheduleScenario(11, 6, schedule([[3,  11,  5,  9],  [1,  9,  3,  8],  [2,  9,  6,  7],  [4,  9,  6,  8],  [1,  4,  3,  6],  [2,  8,  4,  11],  [2,  7,  3,  10],  [1,  7,  5,  10],  [1,  2,  5,  6],  [4,  10,  5,  11],  [7,  10,  8,  11]])),
  // Only reachable once the club has 12 members (6 Level 1 + 6 Level 2): legacy schedules moved up as above, and new
  // ones for 11 people 5 + 6 and 12 people 6 + 6.
  makeScheduleScenario(6, 0, schedule([[7,  8,  9,  10],  [7,  9,  11,  12],  [7,  11,  8,  10],  [9,  12,  10,  11],  [7,  12,  8,  9],  [8,  11,  10,  12]])),
  makeScheduleScenario(7, 1, schedule([[1,  7,  8,  9],  [1,  8,  10,  11],  [7,  9,  11,  12],  [1,  10,  7,  12],  [8,  11,  10,  12],  [1,  9,  8,  10],  [7,  11,  9,  12]]), relaxedOneLevel1),
  makeScheduleScenario(8, 2, schedule([[1, 8, 2, 11], [7, 9, 10, 12], [1, 7, 2, 8], [9, 10, 11, 12], [1, 10, 2, 7], [8, 11, 9, 12], [1, 9, 2, 10], [7, 11, 8, 12]])),
  makeScheduleScenario(9, 3, schedule([[1,  8,  2,  12],  [1,  9,  3,  10],  [2,  10,  3,  12],  [7,  8,  9,  10],  [1,  12,  3,  11],  [1,  7,  2,  8],  [7,  9,  11,  12],  [2,  11,  3,  9],  [7,  11,  8,  10]])),
  makeScheduleScenario(10, 4, schedule([[1,  3,  2,  4],  [1,  4,  2,  3],  [1,  7,  3,  10],  [2,  10,  3,  11],  [2,  8,  4,  9],  [1,  9,  4,  12],  [7,  10,  8,  11],  [8,  9,  11,  12],  [7,  12,  10,  11],  [7,  8,  9,  12]])),
  makeScheduleScenario(11, 5, schedule([[3,  9,  4,  12],  [1,  9,  3,  7],  [3,  12,  4,  8],  [7,  8,  9,  11],  [8,  10,  11,  12],  [1,  12,  3,  11],  [1,  11,  2,  9],  [1,  4,  2,  5],  [2,  7,  5,  10],  [2,  10,  5,  8],  [4,  10,  5,  7]])),
  makeScheduleScenario(12, 6, schedule([[1,  8,  6,  7],  [7,  9,  10,  11],  [2,  12,  3,  7],  [4,  11,  6,  10],  [1,  12,  2,  10],  [5,  7,  6,  12],  [3,  12,  5,  9],  [4,  8,  6,  9],  [1,  3,  2,  4],  [3,  11,  5,  8],  [8,  11,  9,  10],  [1,  2,  4,  5]])),
];
// Sessions from LEVEL_RULES_FROM until SCHEDULE_V2_FROM, kept exactly as they were played: in these, two players of
// the same Level met three times. From SCHEDULE_V2_FROM no two players meet more than twice, unless their Level has
// only the two of them (then they face each other in every match, as Level 1 + Level 2 against Level 1 + Level 2).
export const SCHEDULE_V2_FROM = "2026-12-26";
const scheduleScenariosBeforeV2: ScheduleScenario[] = [
  makeScheduleScenario(7, 5, schedule([[1, 7, 2, 8], [1, 3, 4, 5], [2, 7, 3, 8], [4, 7, 5, 8], [1, 2, 3, 4], [5, 7, 1, 8], [2, 4, 3, 5]])),
  makeScheduleScenario(8, 6, schedule([[1, 7, 2, 8], [4, 7, 5, 8], [3, 7, 6, 8], [5, 7, 4, 8], [1, 2, 3, 6], [1, 3, 2, 6], [1, 6, 4, 5], [2, 4, 3, 5]])),
  makeScheduleScenario(7, 2, schedule([[1,  7,  2,  8],  [7,  9,  10,  11],  [1,  8,  2,  9],  [1,  10,  2,  11],  [7,  8,  9,  10],  [1,  11,  2,  7],  [8,  10,  9,  11]])),
  makeScheduleScenario(8, 2, schedule([[1,  7,  2,  8],  [1,  10,  2,  11],  [1,  9,  2,  12],  [1,  11,  2,  10],  [7,  8,  9,  12],  [7,  9,  8,  12],  [7,  12,  10,  11],  [8,  10,  9,  11]])),
];
// Sessions before LEVEL_RULES_FROM (top 4 ELO = Level 1, Level 2 draws from 5), kept exactly as they were played.
const legacyScheduleScenarios: ScheduleScenario[] = [
  makeScheduleScenario(5, 0, schedule([[2, 3, 4, 5, "MỞ"], [1, 4, 3, 5, "MỞ"], [1, 5, 2, 4, "MỞ"], [1, 3, 2, 5, "MỞ"], [1, 2, 3, 4, "MỞ"]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(6, 0, schedule([[5, 6, 7, 8], [5, 7, 9, 10], [5, 9, 6, 8], [7, 10, 8, 9], [5, 10, 6, 7], [6, 9, 8, 10]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(6, 1, schedule([[1, 5, 6, 7], [1, 6, 8, 9], [5, 8, 7, 9], [1, 8, 5, 7], [1, 7, 6, 9], [5, 9, 6, 8]], LEGACY_FIRST_SLOT), relaxedOneLevel1),
  makeScheduleScenario(6, 2, schedule([[1, 5, 2, 6], [1, 7, 2, 8], [5, 6, 7, 8], [1, 6, 2, 5], [1, 8, 2, 7], [5, 7, 6, 8]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(6, 3, schedule([[1, 2, 3, 5], [1, 3, 2, 6], [1, 5, 2, 7], [1, 6, 3, 7], [2, 5, 6, 7], [3, 6, 5, 7]], LEGACY_FIRST_SLOT), relaxedThreeThree),
  makeScheduleScenario(6, 4, schedule([[1, 2, 3, 4], [1, 5, 2, 6], [3, 5, 4, 6], [1, 3, 2, 4], [1, 6, 2, 5], [3, 6, 4, 5]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(7, 1, schedule([[1, 5, 6, 7], [1, 6, 8, 9], [5, 7, 9, 10], [1, 8, 5, 10], [6, 9, 8, 10], [1, 7, 6, 8], [5, 9, 7, 10]], LEGACY_FIRST_SLOT), relaxedOneLevel1),
  makeScheduleScenario(7, 2, schedule([[1, 5, 2, 6], [5, 7, 8, 9], [1, 6, 2, 7], [1, 8, 2, 9], [5, 6, 7, 8], [1, 9, 2, 5], [6, 8, 7, 9]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(7, 3, schedule([[1, 5, 2, 6], [1, 7, 3, 8], [2, 5, 3, 6], [1, 6, 3, 7], [1, 8, 2, 7], [2, 8, 3, 5], [5, 6, 7, 8]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(7, 4, schedule([[1, 2, 3, 4], [1, 5, 2, 6], [3, 5, 4, 7], [1, 6, 2, 7], [1, 7, 4, 5], [2, 5, 3, 6], [3, 7, 4, 6]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(8, 2, schedule([[1, 5, 2, 6], [1, 8, 2, 9], [1, 7, 2, 10], [1, 9, 2, 8], [5, 6, 7, 10], [5, 7, 6, 10], [5, 10, 8, 9], [6, 8, 7, 9]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(8, 3, schedule([[1, 6, 2, 9], [1, 7, 3, 8], [2, 8, 3, 9], [5, 6, 7, 8], [1, 8, 2, 5], [1, 9, 3, 6], [2, 7, 3, 5], [5, 7, 6, 9]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(8, 4, schedule([[1, 2, 3, 4], [1, 3, 2, 4], [1, 5, 2, 6], [1, 6, 3, 8], [2, 5, 4, 7], [3, 7, 4, 8], [5, 6, 7, 8], [5, 7, 6, 8]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(9, 3, schedule([[1, 6, 2, 10], [1, 7, 3, 8], [2, 8, 3, 10], [5, 6, 7, 8], [1, 10, 3, 9], [1, 5, 2, 6], [5, 7, 9, 10], [2, 9, 3, 7], [5, 9, 6, 8]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(9, 4, schedule([[1, 2, 3, 4], [1, 3, 2, 4], [1, 6, 2, 9], [1, 5, 3, 6], [2, 7, 4, 8], [3, 8, 4, 9], [5, 6, 7, 8], [5, 7, 6, 9], [5, 8, 7, 9]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(10, 4, schedule([[1, 3, 2, 4], [1, 4, 2, 3], [1, 5, 3, 8], [2, 8, 3, 9], [2, 6, 4, 7], [1, 7, 4, 10], [5, 8, 6, 9], [6, 7, 9, 10], [5, 10, 8, 9], [5, 6, 7, 10]], LEGACY_FIRST_SLOT)),
  // Only reachable once the club has 11 members (4 Level 1 + 7 Level 2).
  makeScheduleScenario(7, 0, schedule([[5, 6, 9, 10], [7, 8, 5, 11], [9, 11, 8, 10], [6, 7, 5, 9], [10, 11, 6, 9], [7, 10, 8, 11], [6, 8, 5, 7]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(8, 1, schedule([[1, 11, 6, 8], [1, 7, 5, 10], [1, 9, 8, 11], [1, 6, 5, 9], [7, 10, 9, 11], [5, 8, 6, 10], [5, 7, 10, 11], [8, 9, 6, 7]], LEGACY_FIRST_SLOT), relaxedOneLevel1),
  makeScheduleScenario(9, 2, schedule([[1, 5, 2, 9], [1, 11, 2, 8], [1, 10, 2, 7], [1, 6, 2, 11], [7, 9, 6, 10], [5, 8, 6, 9], [5, 7, 8, 11], [10, 11, 5, 9], [7, 10, 6, 8]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(10, 3, schedule([[1, 10, 2, 8], [1, 9, 3, 11], [2, 7, 3, 6], [1, 5, 2, 11], [1, 8, 3, 9], [2, 6, 3, 5], [7, 10, 9, 11], [5, 7, 6, 10], [6, 8, 9, 10], [5, 8, 7, 11]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(11, 4, schedule([[1, 3, 2, 4], [1, 4, 2, 3], [1, 6, 3, 5], [1, 11, 4, 9], [2, 10, 3, 8], [2, 7, 4, 8], [5, 9, 7, 11], [6, 10, 8, 9], [5, 6, 10, 11], [6, 7, 5, 8], [7, 10, 9, 11]], LEGACY_FIRST_SLOT)),
  // Only reachable once the club has 12 members (4 Level 1 + 8 Level 2).
  makeScheduleScenario(8, 0, schedule([[7, 9, 8, 11], [5, 6, 10, 12], [8, 10, 5, 9], [7, 12, 6, 11], [9, 10, 6, 7], [8, 12, 5, 11], [7, 11, 5, 10], [8, 9, 6, 12]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(9, 1, schedule([[1, 5, 6, 8], [1, 12, 9, 10], [1, 11, 5, 7], [1, 8, 6, 7], [9, 11, 10, 12], [5, 11, 9, 12], [6, 10, 7, 8], [10, 11, 8, 9], [7, 12, 5, 6]], LEGACY_FIRST_SLOT), relaxedOneLevel1),
  makeScheduleScenario(10, 2, schedule([[1, 5, 2, 12], [1, 11, 2, 6], [1, 8, 2, 9], [1, 7, 2, 10], [5, 9, 8, 10], [11, 12, 6, 7], [5, 11, 8, 12], [7, 10, 6, 9], [8, 9, 6, 12], [5, 10, 7, 11]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(11, 3, schedule([[1, 11, 2, 10], [1, 9, 3, 7], [2, 12, 3, 6], [1, 8, 2, 5], [1, 10, 3, 12], [2, 11, 3, 8], [6, 9, 5, 7], [6, 10, 5, 8], [7, 12, 5, 11], [9, 10, 6, 12], [8, 11, 7, 9]], LEGACY_FIRST_SLOT)),
  makeScheduleScenario(12, 4, schedule([[1, 3, 2, 4], [1, 4, 2, 3], [1, 5, 3, 12], [1, 7, 4, 9], [2, 11, 3, 8], [2, 6, 4, 10], [5, 12, 8, 11], [6, 9, 7, 10], [6, 8, 9, 12], [7, 11, 5, 10], [6, 12, 9, 11], [8, 10, 5, 7]], LEGACY_FIRST_SLOT)),
];
export const findScheduleScenario = (participantCount: number, level1Count: number, sessionDate?: string) => {
  // Sessions played before SCHEDULE_V2_FROM keep the schedule they were played with.
  const before = sessionDate && String(sessionDate) < SCHEDULE_V2_FROM && levelTwoFirstSlotFor(sessionDate) !== LEGACY_FIRST_SLOT
    && scheduleScenariosBeforeV2.find((item) => item.participantCount === participantCount && item.level1Count === level1Count);
  if (before) return before;
  const scenarios = levelTwoFirstSlotFor(sessionDate) === LEGACY_FIRST_SLOT ? legacyScheduleScenarios : scheduleScenarios;
  if (participantCount === 5) return scenarios.find((item) => item.participantCount === 5) ?? null;
  const scenario = scenarios.find((item) => item.participantCount === participantCount && item.level1Count === level1Count);
  return scenario ?? null;
};

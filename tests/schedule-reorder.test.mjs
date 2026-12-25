import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { reorderMatchesForRest, summarizeMatchRestBalance } from "../lib/schedule-reorder.js";

const scheduleSource = fs.readFileSync("lib/schedule-scenarios.ts", "utf8");
// Current scenarios: Level 2 draws from 7. Legacy ones (sessions before LEVEL_RULES_FROM) pass LEGACY_FIRST_SLOT: from 5.
const scenarioRegex = /makeScheduleScenario\((\d+),\s*(\d+),\s*schedule\((\[\[[^\n]*?\]\])(,\s*LEGACY_FIRST_SLOT)?\)/g;

const matchTypeLabel = (team, levelTwoFirstSlot) => team.every((slot) => slot < levelTwoFirstSlot)
  ? "L1 + L1"
  : team.every((slot) => slot >= levelTwoFirstSlot)
    ? "L2 + L2"
    : "L1 + L2";

const schedule = (patterns, levelTwoFirstSlot) => patterns.map(([a1, a2, b1, b2, type]) => {
  const teamA = [a1, a2];
  const teamB = [b1, b2];
  const teamALabel = matchTypeLabel(teamA, levelTwoFirstSlot);
  const teamBLabel = matchTypeLabel(teamB, levelTwoFirstSlot);
  return { teamA, teamB, type: type ?? (teamALabel === teamBLabel ? teamALabel : "LINH HOẠT") };
});

const canonicalMatch = (match) => JSON.stringify(match);
const canonicalMultiset = (matches) => matches.map(canonicalMatch).sort();

const readScheduleScenarios = () => {
  const scenarios = [];
  let match;
  while ((match = scenarioRegex.exec(scheduleSource))) {
    const participantCount = Number(match[1]);
    const level1Count = Number(match[2]);
    const legacy = Boolean(match[4]);
    // The schedules replaced on SCHEDULE_V2_FROM, kept for the sessions played with them.
    const beforeV2 = match.index > scheduleSource.indexOf("const scheduleScenariosBeforeV2") && match.index < scheduleSource.indexOf("const legacyScheduleScenarios");
    const patterns = Function(`return ${match[3]}`)();
    scenarios.push({
      beforeV2,
      id: `${legacy ? "legacy:" : beforeV2 ? "before-v2:" : ""}${participantCount === 5 ? "5-open" : `${participantCount}-${level1Count}L1-${participantCount - level1Count}L2`}`,
      participantCount,
      level1Count,
      legacy,
      matches: schedule(patterns, legacy ? 5 : 7),
    });
  }
  return scenarios;
};

const bestKnownMaxStreak = new Map([
  ["5-open", 4],
  ["legacy:5-open", 4],
  // Current rules: the same match sets as the legacy 6-0, 6-1 and 6-3 below with the Levels swapped.
  ["6-6L1-0L2", 3],
  ["6-5L1-1L2", 3],
  ["6-0L1-6L2", 3],
  ["6-1L1-5L2", 3],
  // 6 x L2: with every player on 4 matches, no repeated partners and each opponent pair
  // meeting at most 3 times, no match set can keep every streak at 2 (exhaustively checked).
  ["legacy:6-0L1-6L2", 3],
  ["legacy:6-1L1-5L2", 3],
  ["6-3L1-3L2", 3],
  ["legacy:6-3L1-3L2", 3],
  // 3 Level 1 need six L1 + L2 matches, each using two of the three Level 1 players, so any two of
  // them share a player and cannot be adjacent; the four L2 matches cannot separate six of them.
  ["legacy:10-3L1-7L2", 2],
]);

// Current rules (at most 6 Level 1 and 6 Level 2, up to a club of 12): every attendance that can happen has exactly
// one schedule.
const CURRENT_CASES = { 6: [0, 1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6], 8: [2, 3, 4, 5, 6], 9: [3, 4, 5, 6], 10: [4, 5, 6], 11: [5, 6], 12: [6] };

test("current schedule library: one schedule per possible attendance, each a fair round", () => {
  const current = readScheduleScenarios().filter((scenario) => !scenario.legacy && !scenario.beforeV2 && scenario.participantCount !== 5);
  const keys = current.map((scenario) => `${scenario.participantCount}-${scenario.level1Count}`).sort();
  const expected = Object.entries(CURRENT_CASES).flatMap(([count, level1Counts]) => level1Counts.map((level1) => `${count}-${level1}`)).sort();
  assert.deepEqual(keys, expected);
  for (const scenario of current) {
    const level2Count = scenario.participantCount - scenario.level1Count;
    // Level 1 draws 1…k and Level 2 draws 7…7+m-1: the missing numbers are the last of each Level.
    const slots = [...Array(scenario.level1Count).keys()].map((index) => 1 + index).concat([...Array(level2Count).keys()].map((index) => 7 + index));
    const plays = new Map();
    const partners = new Set();
    assert.equal(scenario.matches.length, scenario.participantCount, scenario.id);
    for (const match of scenario.matches) {
      for (const team of [match.teamA, match.teamB]) {
        const pair = [...team].sort((a, b) => a - b).join("+");
        assert.ok(!partners.has(pair), `${scenario.id}: partners ${pair} twice`);
        partners.add(pair);
        for (const slot of team) plays.set(slot, (plays.get(slot) ?? 0) + 1);
      }
    }
    assert.deepEqual([...plays.keys()].sort((a, b) => a - b), slots, scenario.id);
    assert.ok([...plays.values()].every((count) => count === 4), `${scenario.id}: everyone plays 4`);
  }
});

test("schedule library reorder keeps every match unchanged", () => {
  for (const scenario of readScheduleScenarios()) {
    const reordered = reorderMatchesForRest(scenario.matches);
    assert.deepEqual(canonicalMultiset(reordered), canonicalMultiset(scenario.matches), scenario.id);
  }
});

test("schedule library reorder limits back-to-back play where the fixed matches allow it", () => {
  for (const scenario of readScheduleScenarios()) {
    const reordered = reorderMatchesForRest(scenario.matches);
    const before = summarizeMatchRestBalance(scenario.matches);
    const after = summarizeMatchRestBalance(reordered);
    const expectedMax = bestKnownMaxStreak.get(scenario.id) ?? (scenario.participantCount === 10 ? 1 : 2);

    assert.ok(after.maxStreak <= expectedMax, `${scenario.id}: max streak ${after.maxStreak}`);
    assert.ok(after.overTwoHits <= before.overTwoHits, `${scenario.id}: over-two hits increased`);
    assert.ok(after.transitionOverlap <= before.transitionOverlap, `${scenario.id}: consecutive-player overlap increased`);
  }
});
test("current schedule library: no two players meet more than twice, unless they are the only two of their Level", () => {
  // 6 people with 2 + 4 of a Level: two pairs meeting three times is the price of nobody playing three matches in a
  // row (exhaustively checked: with every pair at most twice, someone always plays three in a row).
  const allowedThree = new Map([["6-2L1-4L2", 2], ["6-4L1-2L2", 2]]);
  for (const scenario of readScheduleScenarios().filter((item) => !item.legacy && !item.beforeV2)) {
    const level1 = [...Array(scenario.level1Count).keys()].map((index) => 1 + index);
    const level2 = [...Array(scenario.participantCount - scenario.level1Count).keys()].map((index) => 7 + index);
    const onlyTwo = [level1, level2].filter((slots) => slots.length === 2).map((slots) => slots.join("-"));
    const met = new Map();
    for (const { teamA, teamB } of scenario.matches) for (const x of teamA) for (const y of teamB) {
      const pair = `${Math.min(x, y)}-${Math.max(x, y)}`;
      met.set(pair, (met.get(pair) ?? 0) + 1);
    }
    const over = [...met].filter(([pair, times]) => times > 2 && !onlyTwo.includes(pair));
    assert.ok(over.length <= (allowedThree.get(scenario.id) ?? 0) && over.every(([, times]) => times === 3), `${scenario.id}: ${JSON.stringify(over)}`);
  }
});

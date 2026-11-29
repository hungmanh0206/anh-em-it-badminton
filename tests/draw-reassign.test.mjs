import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDrawReassignmentPlan, isDrawSlotValid } from "../lib/draw-reassign.js";

const byId = (assignments) => new Map(assignments.map((assignment) => [assignment.memberId, assignment.drawnNumber]));
const assertUnique = (values) => assert.equal(new Set(values).size, values.length);

test("reassigns only members who already drew during an unfinished draw", () => {
  const rows = [
    { memberId: "l1-a", choice: "attending", level: 1, drawnNumber: 1 },
    { memberId: "l1-b", choice: "attending", level: 1, drawnNumber: 2 },
    { memberId: "l1-c", choice: "attending", level: 1, drawnNumber: null },
    { memberId: "l2-a", choice: "attending", level: 2, drawnNumber: 5 },
    { memberId: "l2-b", choice: "attending", level: 2, drawnNumber: null },
    { memberId: "l2-c", choice: "attending", level: 2, drawnNumber: null },
    { memberId: "l2-left", choice: "absent", level: 2, drawnNumber: 6 },
  ];

  const plan = buildDrawReassignmentPlan(rows, { assignAll: false, random: () => 0.42 });
  const assigned = byId(plan.assignments);

  assert.equal(plan.canOpenDraw, true);
  assert.equal(plan.allDrawn, false);
  assert.deepEqual([...assigned.keys()].sort(), ["l1-a", "l1-b", "l2-a"]);
  assert.ok(plan.clearMemberIds.includes("l2-left"));
  assertUnique([...assigned.values()]);
  for (const row of rows.filter((item) => assigned.has(item.memberId))) {
    assert.equal(isDrawSlotValid(row.level, assigned.get(row.memberId), plan.level1Count, plan.level2Count, plan.participantCount), true);
  }
});

test("assigns every attendee after the schedule was already opened", () => {
  const rows = [
    { memberId: "l1-a", choice: "attending", level: 1, drawnNumber: 1 },
    { memberId: "l1-b", choice: "attending", level: 1, drawnNumber: 2 },
    { memberId: "l1-c", choice: "attending", level: 1, drawnNumber: 3 },
    { memberId: "l1-new", choice: "attending", level: 1, drawnNumber: null },
    { memberId: "l2-a", choice: "attending", level: 2, drawnNumber: 5 },
    { memberId: "l2-b", choice: "attending", level: 2, drawnNumber: 6 },
    { memberId: "l2-c", choice: "attending", level: 2, drawnNumber: 7 },
    { memberId: "l2-d", choice: "attending", level: 2, drawnNumber: 8 },
  ];

  const plan = buildDrawReassignmentPlan(rows, { assignAll: true, random: () => 0.25 });
  const assigned = byId(plan.assignments);

  assert.equal(plan.canOpenDraw, true);
  assert.equal(plan.allDrawn, true);
  assert.deepEqual([...assigned.keys()].sort(), rows.map((row) => row.memberId).sort());
  assertUnique([...assigned.values()]);
  for (const row of rows) {
    assert.equal(isDrawSlotValid(row.level, assigned.get(row.memberId), plan.level1Count, plan.level2Count, plan.participantCount), true);
  }
});

test("clears stale numbers when the changed attendance cannot form a schedule", () => {
  const plan = buildDrawReassignmentPlan([
    { memberId: "a", choice: "attending", level: 1, drawnNumber: 1 },
    { memberId: "b", choice: "attending", level: 1, drawnNumber: 2 },
    { memberId: "c", choice: "attending", level: 2, drawnNumber: 5 },
    { memberId: "d", choice: "attending", level: 2, drawnNumber: 6 },
  ]);

  assert.equal(plan.canOpenDraw, false);
  assert.equal(plan.allDrawn, false);
  assert.deepEqual(plan.clearMemberIds.sort(), ["a", "b", "c", "d"]);
  assert.deepEqual(plan.assignments, []);
});

test("sessions before LEVEL_RULES_FROM keep the old draw rules, later ones use 6 Level 1 + 4 Level 2", async () => {
  const { LEVEL_RULES_FROM, drawSlotsForLevel, hasScheduleScenario } = await import("../lib/draw-reassign.js");
  const before = "2026-11-28";
  assert.ok(before < LEVEL_RULES_FROM);
  // Old: Level 1 from 1, Level 2 from 5; 3 L1 + 5 L2 (the 28/11 session) still has its schedule.
  assert.deepEqual(drawSlotsForLevel(1, 3, 5, 8, before), [1, 2, 3]);
  assert.deepEqual(drawSlotsForLevel(2, 3, 5, 8, before), [5, 6, 7, 8, 9]);
  assert.equal(hasScheduleScenario(8, 3, before), true);
  // New: Level 2 from 7; the missing numbers are the last of each Level.
  assert.deepEqual(drawSlotsForLevel(1, 6, 4, 10, LEVEL_RULES_FROM), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(drawSlotsForLevel(2, 6, 4, 10, LEVEL_RULES_FROM), [7, 8, 9, 10]);
  assert.deepEqual(drawSlotsForLevel(1, 5, 4, 9, LEVEL_RULES_FROM), [1, 2, 3, 4, 5]);
  assert.deepEqual(drawSlotsForLevel(2, 6, 2, 8, LEVEL_RULES_FROM), [7, 8]);
  // 7 Level 2 never happens under the new rules (at most 6, in a club of 12).
  assert.equal(hasScheduleScenario(10, 3, LEVEL_RULES_FROM), false);
  assert.equal(hasScheduleScenario(10, 3, before), true);
  assert.equal(hasScheduleScenario(8, 4, LEVEL_RULES_FROM), true);
  // Five attendees play without Levels under both.
  assert.deepEqual(drawSlotsForLevel(2, 2, 3, 5, LEVEL_RULES_FROM), [1, 2, 3, 4, 5]);
  // No date (the schedule library) means the new rules.
  assert.deepEqual(drawSlotsForLevel(2, 6, 4, 10), [7, 8, 9, 10]);
});

test("reassignment follows the session's rules", () => {
  const rows = [1, 2, 3, 4].map((index) => ({ memberId: `l1-${index}`, choice: "attending", level: 1, drawnNumber: null }))
    .concat([1, 2, 3, 4].map((index) => ({ memberId: `l2-${index}`, choice: "attending", level: 2, drawnNumber: null })));
  const level2Numbers = (sessionDate) => buildDrawReassignmentPlan(rows, { assignAll: true, random: () => 0.3, sessionDate })
    .assignments.filter((assignment) => assignment.memberId.startsWith("l2")).map((assignment) => assignment.drawnNumber).sort((a, b) => a - b);
  assert.deepEqual(level2Numbers("2026-11-28"), [5, 6, 7, 8]);
  assert.deepEqual(level2Numbers("2026-12-05"), [7, 8, 9, 10]);
});

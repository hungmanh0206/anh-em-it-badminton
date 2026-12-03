import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateMonthRace } from "../lib/month-race.js";

const player = (id, elo, points, extra = {}) => ({ id, name: id, elo, attendance: 0.9, points, pointDiff: 0, pointsFor: 0, matches: 4, ...extra });

test("with no session left the leader is champion for sure, ties broken by point difference", () => {
  const rows = simulateMonthRace({ players: [player("a", 1000, 5, { pointDiff: 3 }), player("b", 1200, 5, { pointDiff: 9 }), player("c", 900, 2)], sessionsLeft: 0, runs: 50 });
  assert.deepEqual(rows.map((r) => [r.id, r.chance]), [["b", 1], ["a", 0], ["c", 0]]);
});

test("chances add up to 1, follow ELO and points, and are the same for the same input", () => {
  const players = [player("a", 1300, 6), player("b", 1100, 6), player("c", 1000, 5), player("d", 900, 5), player("e", 800, 4), player("f", 950, 4)];
  const first = simulateMonthRace({ players, sessionsLeft: 3, runs: 1500 });
  assert.ok(Math.abs(first.reduce((sum, r) => sum + r.chance, 0) - 1) < 1e-9);
  assert.equal(first[0].id, "a");
  assert.ok(first.find((r) => r.id === "a").chance > first.find((r) => r.id === "e").chance);
  assert.deepEqual(simulateMonthRace({ players, sessionsLeft: 3, runs: 1500 }), first);
});

test("a member who never comes cannot catch up", () => {
  const rows = simulateMonthRace({ players: [player("a", 1000, 3), player("b", 1000, 3), player("c", 1000, 3), player("d", 1000, 3), player("e", 1000, 3), player("away", 2000, 2, { attendance: 0 })], sessionsLeft: 2, runs: 800 });
  assert.equal(rows.find((r) => r.id === "away").chance, 0);
});

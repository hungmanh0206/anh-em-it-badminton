import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMonthRecapFacts, monthRecapSource } from "../lib/month-recap-facts.js";

const names = { a: "An", b: "Bình", c: "Cường", d: "Dũng" };
const sessions = [{ id: "s1", session_date: "2026-11-07" }, { id: "s2", session_date: "2026-11-14" }];
const matches = [
  { id: "m1", session_id: "s1", match_no: 1, team_a: ["a", "b"], team_b: ["c", "d"], score_a: 21, score_b: 19 },
  { id: "m2", session_id: "s1", match_no: 2, team_a: ["a", "b"], team_b: ["c", "d"], score_a: 21, score_b: 6 },
  { id: "m3", session_id: "s2", match_no: 1, team_a: ["a", "c"], team_b: ["b", "d"], score_a: 18, score_b: 21 },
  { id: "m4", session_id: "other", match_no: 1, team_a: ["a", "c"], team_b: ["b", "d"], score_a: 21, score_b: 0 },
];
const results = [
  { member_id: "b", rank: 1, total_points: 3, point_diff: 20, matches_played: 3, level_next_month: "1" },
  { member_id: "a", rank: 2, total_points: 2, point_diff: 14, matches_played: 3, level_next_month: "1" },
  { member_id: "c", rank: 3, total_points: 1, point_diff: -14, matches_played: 3, level_next_month: "2" },
  { member_id: "d", rank: 4, total_points: 0, point_diff: -20, matches_played: 3, level_next_month: "2" },
];
const eloChanges = [{ member_id: "b", match_id: "m1", elo_change: "8" }, { member_id: "d", match_id: "m2", elo_change: "-9.25" }, { member_id: "a", match_id: "m4", elo_change: "50" }];

test("ranks by the stored rank and counts only this month's scored matches", () => {
  const facts = buildMonthRecapFacts({ month: "2026-11-01", results, previousLevels: { a: "1", b: "2", c: "1", d: "2" }, sessions, matches, names, eloChanges });
  assert.equal(facts.month, "Tháng 11/2026");
  assert.deepEqual([facts.sessionCount, facts.matchCount, facts.playerCount], [2, 3, 4]);
  assert.equal(facts.champion.name, "Bình");
  assert.deepEqual(facts.podium.map((row) => row.name), ["Bình", "An", "Cường"]);
  assert.deepEqual([facts.champion.wins, facts.champion.winRate], [3, 100]);
  assert.deepEqual(facts.eloTopGain, { name: "Bình", eloChange: 8 });
  assert.deepEqual(facts.eloTopLoss, { name: "Dũng", eloChange: -9.2 });
  assert.deepEqual(facts.bestPair, { names: ["An", "Bình"], played: 2, wins: 2, winRate: 100 });
  assert.deepEqual(facts.biggestWin, { date: "07/11", winners: ["An", "Bình"], losers: ["Cường", "Dũng"], score: "21-6", margin: 15 });
  assert.deepEqual(facts.levelChanges, [{ name: "Bình", from: 2, to: 1 }, { name: "Cường", from: 1, to: 2 }]);
  assert.ok(!("memberId" in facts.champion));
});

test("the fingerprint ignores row order and follows a changed result", () => {
  const base = monthRecapSource({ results, matches });
  assert.equal(monthRecapSource({ results: [...results].reverse(), matches: [...matches].reverse() }), base);
  assert.notEqual(monthRecapSource({ results: results.map((row) => (row.member_id === "a" ? { ...row, rank: 3 } : row)), matches }), base);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMemberRecapFacts, memberRecapSource } from "../lib/member-recap-facts.js";

const members = [["a", "An", 1300], ["b", "Bình", 1100], ["c", "Cường", 1000], ["d", "Dũng", 900]].map(([id, name, elo]) => ({ id, name, level: 1, active: true, joinedOn: null, elo }));
const m = (id, date, no, a, b, sa, sb) => ({ id, date, no, a, b, sa, sb, expA: 0.5 });
const matches = [
  m("1", "2026-11-07", 1, ["a", "b"], ["c", "d"], 21, 15),
  m("2", "2026-11-07", 2, ["a", "c"], ["b", "d"], 21, 19),
  m("3", "2026-11-07", 3, ["a", "b"], ["c", "d"], 21, 10),
  m("4", "2026-11-14", 1, ["a", "b"], ["c", "d"], 18, 21),
  m("5", "2026-11-14", 2, ["a", "d"], ["b", "c"], 21, 12),
];
const data = { members, matches, sessions: [{ date: "2026-11-07", present: ["a", "b", "c", "d"] }, { date: "2026-11-14", present: ["a", "b", "c", "d"] }], eloBySession: [{ date: "2026-11-07", r: { a: 1250 } }, { date: "2026-11-14", r: { a: 1300 } }] };

test("a member's form: record, streaks, partners and rivals", () => {
  const f = buildMemberRecapFacts(data, "a");
  assert.deepEqual([f.name, f.elo, f.eloRank, f.matches, f.wins, f.winRate], ["An", 1300, 1, 5, 4, 80]);
  assert.equal(f.recentForm, "TTTBT");
  assert.deepEqual(f.currentStreak, { type: "thắng", length: 1 });
  assert.equal(f.bestWinStreak, 3);
  assert.equal(f.usualPartner.name, "Bình");
  assert.deepEqual([f.bestPartner.name, f.bestPartner.winRate], ["Bình", 67]);
  assert.equal(f.worstPartner, null);
  assert.deepEqual([f.toughestOpponent.name, f.toughestOpponent.matches], ["Cường", 4]);
  assert.equal(f.eloLast4Weeks, 50);
  assert.deepEqual(f.sessionsAttended, { came: 2, held: 2 });
});

test("unknown member gives null; no matches gives a bare record; the fingerprint follows a score", () => {
  assert.equal(buildMemberRecapFacts(data, "zz"), null);
  assert.deepEqual(buildMemberRecapFacts({ ...data, matches: [] }, "a"), { name: "An", level: 1, matches: 0 });
  assert.notEqual(memberRecapSource(data, "a"), memberRecapSource({ ...data, matches: data.matches.map((x) => (x.id === "1" ? { ...x, sb: 16 } : x)) }, "a"));
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSessionRecapFacts, sessionRecapSource } from "../lib/session-recap-facts.js";

const names = { a: "An", b: "Bình", c: "Cường", d: "Dũng" };
const matches = [
  { id: "m2", match_no: 2, team_a: ["a", "c"], team_b: ["b", "d"], score_a: 21, score_b: 8 },
  { id: "m1", match_no: 1, team_a: ["a", "b"], team_b: ["c", "d"], score_a: 22, score_b: 20 },
  { id: "m3", match_no: 3, team_a: ["a", "d"], team_b: ["b", "c"], score_a: null, score_b: null },
];
const eloChanges = [
  { member_id: "a", match_id: "m1", elo_change: "4.5", elo_after: "1004.5" },
  { member_id: "a", match_id: "m2", elo_change: "6", elo_after: "1010.5" },
  { member_id: "d", match_id: "m1", elo_change: "-4.5", elo_after: "995.5" },
  { member_id: "d", match_id: "m2", elo_change: "-6", elo_after: "989.5" },
];

test("counts wins, points and ELO per player from scored matches only", () => {
  const facts = buildSessionRecapFacts({ sessionDate: "2026-11-28", matches, names, eloChanges });
  assert.equal(facts.date, "Thứ Bảy, 28/11/2026");
  assert.equal(facts.matchCount, 2);
  assert.deepEqual(facts.matches.map((match) => match.no), [1, 2]);
  const an = facts.players.find((row) => row.name === "An");
  assert.deepEqual([an.played, an.wins, an.losses, an.pointDiff, an.eloChange, an.eloAfter], [2, 2, 0, 15, 10.5, 1011]);
  assert.equal(facts.players[0].name, "An");
  assert.deepEqual(facts.unbeaten, ["An"]);
  assert.deepEqual(facts.winless, ["Dũng"]);
  assert.deepEqual(facts.closestMatches, [1]);
  assert.deepEqual(facts.biggestWins, [2]);
  assert.equal(facts.eloGainer, "An");
  assert.equal(facts.eloLoser, "Dũng");
});

test("a pair is only a best pair after winning every one of two or more matches together", () => {
  const facts = buildSessionRecapFacts({ sessionDate: "2026-11-28", matches, names });
  assert.deepEqual(facts.bestPairs, []);
  const again = [...matches, { id: "m4", match_no: 4, team_a: ["a", "c"], team_b: ["b", "d"], score_a: 21, score_b: 15 }];
  assert.deepEqual(buildSessionRecapFacts({ sessionDate: "2026-11-28", matches: again, names }).bestPairs, [{ names: ["An", "Cường"], played: 2, wins: 2 }]);
  assert.equal(facts.eloGainer, null);
});

test("the source fingerprint changes with a score and ignores row order and unscored matches", () => {
  const base = sessionRecapSource(matches);
  assert.equal(sessionRecapSource([...matches].reverse()), base);
  assert.equal(sessionRecapSource(matches.filter((match) => match.score_a !== null)), base);
  assert.notEqual(sessionRecapSource(matches.map((match) => (match.match_no === 1 ? { ...match, score_b: 19 } : match))), base);
});

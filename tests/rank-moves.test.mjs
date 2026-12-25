import test from "node:test";
import assert from "node:assert/strict";
import { eloRankMoves, monthRankMoves } from "../lib/rank-moves.js";

const match = (id, no, teamA, teamB, scoreA, scoreB) => ({ id, match_no: no, team_a: teamA, team_b: teamB, score_a: scoreA, score_b: scoreB });
const members = new Map(["a", "b", "c", "d"].map((id) => [id, { username: `u${id}`, name: id.toUpperCase() }]));

test("month: moves compare with the ranking before the latest session of the month", () => {
  const sessions = [
    { session_date: "2026-12-05", matches: [match("m1", 1, ["a", "b"], ["c", "d"], 21, 10)] },
    { session_date: "2026-12-12", matches: [match("m2", 1, ["c", "d"], ["a", "b"], 21, 5), match("m3", 2, ["c", "a"], ["d", "b"], 21, 19)] },
  ];
  // Before 12/12: a and b ahead (a before b by name), then c, d. Now: c (2 wins), then a, d, b.
  const rows = [{ username: "uc", matches: 2 }, { username: "ua", matches: 2 }, { username: "ud", matches: 2 }, { username: "ub", matches: 2 }];
  const moves = monthRankMoves({ rows, sessions, month: "2026-12-01", nextMonth: "2027-01-01", members });
  assert.deepEqual(moves, { uc: 2, ua: -1, ud: 1, ub: -2 });
});

test("month: the first session of a month has nothing to compare with", () => {
  const sessions = [
    { session_date: "2026-11-28", matches: [match("m0", 1, ["a", "b"], ["c", "d"], 21, 10)] },
    { session_date: "2026-12-05", matches: [match("m1", 1, ["a", "b"], ["c", "d"], 21, 10)] },
  ];
  const rows = [{ username: "ua", matches: 1 }];
  assert.deepEqual(monthRankMoves({ rows, sessions, month: "2026-12-01", nextMonth: "2027-01-01", members }), {});
});

test("month: a member with no matches the week before gets no arrow", () => {
  const sessions = [
    { session_date: "2026-12-05", matches: [match("m1", 1, ["a", "b"], ["c", "d"], 21, 10)] },
    { session_date: "2026-12-12", matches: [match("m2", 1, ["a", "e"], ["c", "d"], 21, 10)] },
  ];
  const all = new Map([...members, ["e", { username: "ue", name: "E" }]]);
  const rows = [{ username: "ua", matches: 2 }, { username: "ub", matches: 1 }, { username: "ue", matches: 1 }];
  const moves = monthRankMoves({ rows, sessions, month: "2026-12-01", nextMonth: "2027-01-01", members: all });
  assert.equal(moves.ue, undefined);
  assert.equal(moves.ua, 0);
});

test("elo: players go back to their rating before the latest session's first match", () => {
  const sessions = [{ session_date: "2026-12-12", matches: [match("m1", 1, ["a", "b"], ["c", "d"], 21, 10)] }];
  const rows = [
    { memberId: "a", username: "ua", eloRating: 1016, rank: 1 },
    { memberId: "b", username: "ub", eloRating: 1010, rank: 2 },
    { memberId: "e", username: "ue", eloRating: 1005, rank: 3 },
    { memberId: "c", username: "uc", eloRating: 990, rank: 4 },
    { memberId: "d", username: "ud", eloRating: 984, rank: 5 },
  ];
  const history = [
    { member_id: "a", match_id: "m1", elo_before: 1000 },
    { member_id: "b", match_id: "m1", elo_before: 994 },
    { member_id: "c", match_id: "m1", elo_before: 1006 },
    { member_id: "d", match_id: "m1", elo_before: 1000 },
  ];
  // Before: c 1006, e 1005, a 1000, d 1000 (a before d by id), b 994.
  assert.deepEqual(eloRankMoves({ rows, sessions, history }), { ua: 2, ub: 3, ue: -1, uc: -3, ud: -1 });
});

test("elo: missing history for a match means no arrows", () => {
  const sessions = [{ session_date: "2026-12-12", matches: [match("m1", 1, ["a", "b"], ["c", "d"], 21, 10)] }];
  const rows = [{ memberId: "a", username: "ua", eloRating: 1016, rank: 1 }];
  assert.deepEqual(eloRankMoves({ rows, sessions, history: [{ member_id: "a", match_id: "m1", elo_before: 1000 }] }), {});
});

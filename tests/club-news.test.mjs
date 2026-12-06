import assert from "node:assert/strict";
import { test } from "node:test";
import { anniversaries, badgeChanges, levelRace, milestones, sessionNumbers } from "../lib/club-news.js";

const member = (id, elo, extra = {}) => ({ id, username: id, name: id.toUpperCase(), level: 2, active: true, joinedOn: "2026-07-04", elo, ...extra });
const match = (date, no, a, b, sa, sb) => ({ date, no, a, b, sa, sb, expA: 0.5 });

test("the Level 1 race shows the two either side of the top-6 line, with the gap and the wins it takes", () => {
  const members = [member("a", 1200, { level: 1 }), member("b", 1150, { level: 1 }), member("c", 1100, { level: 1 }), member("d", 1080, { level: 1 }), member("e", 1064, { level: 1 }), member("f", 1046), member("g", 1044, { level: 1 }), member("h", 958), member("x", 1300, { active: false })];
  const race = levelRace(members, { sessionsLeft: 2 });
  assert.deepEqual(race.rows.map((r) => [r.username, r.rank, r.inside, r.gap, r.wins, r.move]), [
    ["e", 5, true, 20, 2, null],
    ["f", 6, true, 2, 1, "up"],
    ["g", 7, false, 2, 1, "down"],
    ["h", 8, false, 88, 6, null],
  ]);
  assert.equal(levelRace(members.slice(0, 6), { sessionsLeft: 1 }), null);
});

test("milestones: a winning run one short of the club record, matches and ELO marks within reach", () => {
  const ids = ["a", "b", "c", "d"];
  const matches = [];
  // a wins 3 then loses (club record 3); later wins 2 in a row (one short of the record).
  [[1, 1], [1, 2], [1, 3], [0, 4], [1, 5], [1, 6]].forEach(([aWins, no]) => matches.push(match(`2026-08-0${Math.ceil(no / 2)}`, no, ["a", "b"], ["c", "d"], aWins ? 21 : 15, aWins ? 15 : 21)));
  const data = { members: ids.map((id) => member(id, id === "c" ? 1090 : 1000)), matches, sessions: [{ date: "2026-08-01", present: ids }] };
  const list = milestones(data);
  assert.equal(list[0].kind, "record");
  assert.equal(list[0].people[0].username, "a");
  assert.match(list[0].text, /cân bằng kỷ lục CLB \(3 trận\)/);
  assert.ok(list.some((m) => m.kind === "elo" && m.people[0].username === "c" && m.left === 10));
});

test("badge changes compare the holders before and after the latest session", () => {
  const ids = ["a", "b", "c", "d"];
  const s1 = "2026-08-01", s2 = "2026-08-08";
  const matches = [match(s1, 1, ["a", "b"], ["c", "d"], 21, 10), match(s1, 2, ["a", "c"], ["b", "d"], 21, 12), match(s2, 1, ["c", "d"], ["a", "b"], 21, 5), match(s2, 2, ["c", "b"], ["a", "d"], 21, 9), match(s2, 3, ["c", "a"], ["b", "d"], 21, 8)];
  const data = { members: ids.map((id) => member(id, 1000)), matches, sessions: [{ date: s1, present: ids }, { date: s2, present: ids }], eloBySession: [{ date: s1, r: {} }, { date: s2, r: {} }] };
  const { date, changes } = badgeChanges(data);
  assert.equal(date, s2);
  const streak = changes.find((c) => c.id === "streak5");
  assert.deepEqual(streak.gained.map((g) => g.username), ["c"]);
  assert.deepEqual(streak.lost.map((l) => l.username), ["a"]);
});

test("the latest session in numbers", () => {
  const d = "2026-08-08";
  const data = { members: ["a", "b", "c", "d"].map((id) => member(id, 1000)), sessions: [{ date: d, present: ["a", "b", "c", "d"] }], matches: [match(d, 1, ["a", "b"], ["c", "d"], 21, 11), match(d, 2, ["a", "c"], ["b", "d"], 23, 21)] };
  const n = sessionNumbers(data);
  assert.deepEqual([n.matches, n.points, n.average, n.deuces, n.widest.score, n.widest.no, n.longest.score], [2, 76, 38, 1, "21-11", 1, "23-21"]);
  assert.deepEqual(n.topScorers, { people: [{ username: "a", name: "A" }], points: 44 });
});

test("anniversaries: those within the week, otherwise the nearest one, grouped by day", () => {
  const data = { members: [member("a", 1000, { joinedOn: "2026-07-04" }), member("b", 1000, { joinedOn: "2026-07-11" })], sessions: [{ date: "2026-07-04" }] };
  assert.deepEqual(anniversaries(data, "2026-12-06").map((d) => [d.date, d.inDays, d.label, d.club, d.people.map((p) => p.username)]), [["2027-01-04", 29, "Tròn nửa năm", true, ["a"]]]);
  assert.deepEqual(anniversaries(data, "2027-01-05").map((d) => [d.date, d.inDays, d.club]), [["2027-01-04", -1, true], ["2027-01-11", 6, false]]);
  assert.equal(anniversaries(data, "2027-07-01")[0].label, "Tròn 1 năm");
});

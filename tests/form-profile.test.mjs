import assert from "node:assert/strict";
import test from "node:test";
import { confidence, formProfile, MIN_GROUP, SURE_GROUP, SURE_Z } from "../lib/form-profile.js";

// A session of four matches: X plays every one, with partner P against the same pair; ELO calls them even.
const session = (date, results) => results.map((won, i) => ({ id: `${date}-${i}`, date, no: i + 1, a: ["X", "P"], b: ["Q", "R"], sa: won ? 21 : 15, sb: won ? 15 : 21, expA: 0.5 }));
const dates = Array.from({ length: 12 }, (_, i) => `2026-${String(1 + Math.floor(i / 4)).padStart(2, "0")}-${String(1 + (i % 4) * 7).padStart(2, "0")}`);

test("nobody who has not played has a profile", () => {
  assert.equal(formProfile(session("2026-01-03", [true]), "Z"), null);
});

test("losing the first half of every session and winning the second is named, with its numbers", () => {
  const matches = dates.flatMap((d) => session(d, [false, false, true, true]));
  const p = formProfile(matches, "X");
  assert.equal(p.matches, 48);
  assert.deepEqual([p.halves.early.w, p.halves.early.m, p.halves.late.w, p.halves.late.m], [0, 24, 24, 24]);
  assert.equal(p.halves.level, "sure");
  assert.equal(p.portrait[0].title, "Khởi động chậm");
  assert.match(p.portrait[0].text, /0\/24 trận \(0%\).*24\/24 trận \(100%\)/);
  // The other side of the net is the mirror image.
  assert.equal(formProfile(matches, "Q").portrait[0].title, "Đuối cuối buổi");
});

test("results that follow the ELO and the clock evenly name nothing", () => {
  const matches = dates.flatMap((d, i) => session(d, i % 2 ? [true, false, true, false] : [false, true, false, true]));
  const p = formProfile(matches, "X");
  assert.equal(p.overall.w, 24);
  assert.ok(Math.abs(p.overall.diff) < 1e-9);
  assert.deepEqual(p.portrait, []);
});

test("a few matches are never named, however lopsided", () => {
  assert.equal(confidence(SURE_Z + 5, MIN_GROUP - 1), "maybe");
  assert.equal(confidence(SURE_Z, MIN_GROUP), "hint");
  assert.equal(confidence(SURE_Z, SURE_GROUP), "sure");
  assert.equal(confidence(-(SURE_Z + 1), 40), "sure");
  assert.equal(confidence(1, 40), "maybe");
});

test("the last sessions, the points and the session chart follow the matches", () => {
  const matches = dates.flatMap((d, i) => session(d, i < 9 ? [false, false, false, false] : [true, true, true, true]));
  const p = formProfile(matches, "X");
  assert.equal(p.recent.sessions, 3);
  assert.equal(p.recent.w, 12);
  assert.equal(p.recent.exp, 6);
  assert.equal(p.bySession.length, 12);
  assert.equal(p.bySession.at(-1).over, 2);
  assert.equal(p.points.pf, (36 * 15 + 12 * 21) / 48);
});

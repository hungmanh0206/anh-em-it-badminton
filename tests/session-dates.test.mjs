import assert from "node:assert/strict";
import test from "node:test";
import {
  dateKey,
  homeSessionDateKey,
  isCheckinWindowOpenForDate,
  lastSessionDateKeyOfMonth,
  moveChoicesFor,
  normalizeSessionDateKey,
  openMoveDaysFor,
  rescheduledOriginalDateKey,
  scoreGraceSessionDateKey,
  sessionDatesOfMonth,
  sessionDayLabel,
  sessionStateForDate,
  sessionTimeFor,
  setSessionChanges,
  targetSessionDateKey,
} from "../lib/session-dates.ts";

const at = (key) => new Date(`${key}T10:00:00`);
const keys = (dates) => dates.map(dateKey);
const moved = (originalDate, sessionDate, changedOn = "2026-12-30", sessionTime = null) => ({ originalDate, kind: "moved", sessionDate, sessionTime, changedOn });
const cancelled = (originalDate, changedOn = "2026-12-30") => ({ originalDate, kind: "cancelled", sessionDate: null, sessionTime: null, changedOn });

test("without changes: every Saturday, check-in Wednesday to Saturday, the Sunday after for score fixes", () => {
  setSessionChanges([]);
  assert.equal(targetSessionDateKey(at("2026-12-28")), "2027-01-02");
  assert.equal(isCheckinWindowOpenForDate(at("2026-12-29")), false);
  assert.equal(isCheckinWindowOpenForDate(at("2026-12-30")), true);
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-02")), true);
  assert.equal(scoreGraceSessionDateKey(at("2027-01-03")), "2027-01-02");
  assert.equal(homeSessionDateKey(at("2027-01-04")), "2027-01-09");
  assert.equal(sessionStateForDate(at("2026-12-28")), "CHỜ THỨ TƯ");
  assert.deepEqual(keys(sessionDatesOfMonth(new Date(2027, 0, 1))), ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.equal(sessionTimeFor("2027-01-02"), "07:00 – 09:00");
});

test("the legacy move of 22/08/2026 stays", () => {
  setSessionChanges([]);
  assert.equal(normalizeSessionDateKey("2026-08-22"), "2026-08-23");
  assert.equal(rescheduledOriginalDateKey("2026-08-23"), "2026-08-22");
  assert.ok(keys(sessionDatesOfMonth(new Date(2026, 7, 1))).includes("2026-08-23"));
});

test("moved to the Sunday after: the session waits for Sunday, check-in stays open, Monday fixes scores", () => {
  setSessionChanges([moved("2027-01-02", "2027-01-03", "2026-12-30", "17:00 – 19:00")]);
  assert.equal(targetSessionDateKey(at("2026-12-30")), "2027-01-03");
  assert.equal(targetSessionDateKey(at("2027-01-02")), "2027-01-03");
  assert.equal(targetSessionDateKey(at("2027-01-03")), "2027-01-03");
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-02")), true);
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-03")), true);
  assert.equal(sessionStateForDate(at("2027-01-02")), "ĐÃ DỜI NGÀY");
  assert.equal(sessionStateForDate(at("2027-01-03")), "ĐANG DIỄN RA");
  assert.equal(scoreGraceSessionDateKey(at("2027-01-03")), null);
  assert.equal(scoreGraceSessionDateKey(at("2027-01-04")), "2027-01-03");
  assert.equal(homeSessionDateKey(at("2027-01-05")), "2027-01-09");
  assert.equal(sessionTimeFor("2027-01-03"), "17:00 – 19:00");
  assert.deepEqual(keys(sessionDatesOfMonth(new Date(2027, 0, 1))), ["2027-01-03", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.equal(sessionDayLabel("2027-01-03"), "Chủ nhật 03/01");
});

test("moved to the Friday before the next Saturday: that Saturday takes over on its own day, not a day late", () => {
  setSessionChanges([moved("2027-01-02", "2027-01-08")]);
  assert.equal(targetSessionDateKey(at("2027-01-07")), "2027-01-08");
  assert.equal(homeSessionDateKey(at("2027-01-09")), "2027-01-09");
  assert.equal(scoreGraceSessionDateKey(at("2027-01-09")), null);
});

test("moved earlier into the month before: it counts in December, January loses it, and the next Saturday follows", () => {
  setSessionChanges([moved("2027-01-02", "2026-12-31", "2026-12-28")]);
  assert.equal(isCheckinWindowOpenForDate(at("2026-12-28")), true);
  assert.equal(targetSessionDateKey(at("2026-12-31")), "2026-12-31");
  assert.equal(homeSessionDateKey(at("2027-01-01")), "2026-12-31");
  assert.equal(homeSessionDateKey(at("2027-01-02")), "2027-01-09");
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-02")), false);
  assert.equal(lastSessionDateKeyOfMonth(new Date(2026, 11, 1)), "2026-12-31");
  assert.deepEqual(keys(sessionDatesOfMonth(new Date(2027, 0, 1))).slice(0, 1), ["2027-01-09"]);
});

test("cancelled: the week shows «Tuần này nghỉ», check-in is closed, no score-fix day, the month skips it", () => {
  setSessionChanges([cancelled("2027-01-30")]);
  assert.equal(targetSessionDateKey(at("2027-01-27")), "2027-01-30");
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-27")), false);
  assert.equal(sessionStateForDate(at("2027-01-27")), "TUẦN NÀY NGHỈ");
  assert.equal(scoreGraceSessionDateKey(at("2027-01-31")), null);
  assert.equal(homeSessionDateKey(at("2027-01-31")), "2027-02-06");
  assert.equal(lastSessionDateKeyOfMonth(new Date(2027, 0, 1)), "2027-01-23");
});

test("the days a session may move to: today on (its own Saturday too, for another time), between the sessions around it", () => {
  setSessionChanges([]);
  assert.deepEqual(moveChoicesFor("2027-01-02", at("2026-12-30")), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
  setSessionChanges([moved("2027-01-09", "2027-01-07")]);
  assert.deepEqual(moveChoicesFor("2027-01-02", at("2027-01-01")), ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"]);
  setSessionChanges([]);
});

test("the same Saturday at another time: «Đã đổi giờ», the new time, no other day involved", () => {
  setSessionChanges([moved("2027-01-02", "2027-01-02", "2026-12-30", "17:00 – 19:00")]);
  assert.equal(targetSessionDateKey(at("2027-01-01")), "2027-01-02");
  assert.equal(sessionStateForDate(at("2027-01-01")), "ĐÃ ĐỔI GIỜ");
  assert.equal(sessionTimeFor("2027-01-02"), "17:00 – 19:00");
  assert.equal(isCheckinWindowOpenForDate(at("2027-01-02")), true);
  assert.equal(scoreGraceSessionDateKey(at("2027-01-03")), "2027-01-02");
  assert.deepEqual(keys(sessionDatesOfMonth(new Date(2027, 0, 1))).slice(0, 2), ["2027-01-02", "2027-01-09"]);
  setSessionChanges([]);
});

test("moving again and again: each move keeps the same window, until no day is left and only cancelling remains", () => {
  setSessionChanges([moved("2027-01-02", "2027-01-03")]);
  // Moved to Sunday, still too few on Sunday: Monday to Friday are left.
  assert.deepEqual(openMoveDaysFor("2027-01-02", at("2027-01-03")), ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
  setSessionChanges([moved("2027-01-02", "2027-01-08", "2027-01-03", "17:00 – 19:00")]);
  assert.equal(targetSessionDateKey(at("2027-01-08")), "2027-01-08");
  // Friday morning: Friday's later times are still open.
  assert.deepEqual(openMoveDaysFor("2027-01-02", at("2027-01-08")), ["2027-01-08"]);
  // Friday night: nothing is left before the next Saturday.
  assert.deepEqual(openMoveDaysFor("2027-01-02", new Date("2027-01-08T20:30:00")), []);
  setSessionChanges([]);
});

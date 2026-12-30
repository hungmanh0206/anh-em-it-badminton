// The club plays every Saturday. A week's session can be moved to another day or cancelled by Admin / Sub-admin
// (table session_changes, migration 030); every date below reads those changes from the registry, which the server
// fills per request (lib/session-changes-server) and the browser from the live table (app/ui/session-change).

export type SessionChange = {
  /** The Saturday the session belonged to. */
  originalDate: string;
  kind: "moved" | "cancelled";
  /** The day it is played instead (moved only). */
  sessionDate: string | null;
  /** Its time when not the usual one (moved only). */
  sessionTime: string | null;
  /** The day the change was made: check-in for a moved session opens from then at the latest. */
  changedOn: string;
};

export const DEFAULT_SESSION_TIME = "07:00 – 09:00";

// Moved before the app could do it: kept so the history of that month stays right.
const legacyChanges: SessionChange[] = [
  { originalDate: "2026-08-22", kind: "moved", sessionDate: "2026-08-23", sessionTime: null, changedOn: "2026-08-17" },
];

let changes: SessionChange[] = legacyChanges;

/** Replaces the registry with the changes read from the database (the legacy ones stay unless overridden). */
export const setSessionChanges = (list: SessionChange[]) => {
  const own = new Set(list.map((change) => change.originalDate));
  changes = [...legacyChanges.filter((change) => !own.has(change.originalDate)), ...list];
};

export const sessionChanges = () => changes;

export const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const dateFromKey = (key: string) => new Date(`${key}T00:00:00`);

export const addDaysKey = (key: string, days: number) => {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
};

/** The Saturday on or after a day. */
export const saturdayOnOrAfterKey = (key: string) => {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + ((6 - date.getDay() + 7) % 7));
  return dateKey(date);
};

/** The change of the session that belonged to this Saturday, if any. */
export const sessionChangeFor = (originalDate: string) => changes.find((change) => change.originalDate === originalDate) ?? null;

/** The change that moved a session onto this day, if any. */
export const movedSessionChangeOn = (sessionDate: string) =>
  changes.find((change) => change.kind === "moved" && change.sessionDate === sessionDate) ?? null;

export const isSessionCancelled = (key: string) => sessionChangeFor(key)?.kind === "cancelled";

export const normalizeSessionDateKey = (key: string) => {
  const change = sessionChangeFor(key);
  return change?.kind === "moved" && change.sessionDate ? change.sessionDate : key;
};

export const rescheduledOriginalDateKey = (key: string) => movedSessionChangeOn(key)?.originalDate ?? null;

/** When the session on this day is played. */
export const sessionTimeFor = (key: string) => movedSessionChangeOn(key)?.sessionTime || DEFAULT_SESSION_TIME;

/** The coming session: the date it is played on (a cancelled one stays the target until its Saturday has passed). */
export const targetSessionDateKey = (now: Date) => {
  const today = dateKey(now);
  // A session moved later than its Saturday keeps the days up to it.
  const later = changes.find((change) => change.kind === "moved" && change.sessionDate && change.sessionDate > change.originalDate && today > change.originalDate && today <= change.sessionDate);
  if (later?.sessionDate) return later.sessionDate;

  let saturday = saturdayOnOrAfterKey(today);
  // A session moved earlier than its Saturday is over once its own day has passed: the next one is the target.
  const moved = sessionChangeFor(saturday);
  if (moved?.kind === "moved" && moved.sessionDate && moved.sessionDate < today) saturday = addDaysKey(saturday, 7);
  return normalizeSessionDateKey(saturday);
};

/** Check-in runs from the Wednesday before a session (or from the day it was moved, if that is sooner) to its day. */
export const isCheckinWindowOpenForDate = (now: Date) => {
  const today = dateKey(now);
  const target = targetSessionDateKey(now);
  if (isSessionCancelled(target)) return false;
  const moved = movedSessionChangeOn(target);
  const wednesday = addDaysKey(moved ? moved.originalDate : saturdayOnOrAfterKey(target), -3);
  const opens = moved && moved.changedOn < wednesday ? moved.changedOn : wednesday;
  return today >= opens && today <= target;
};

// The day after a session (normally Sunday) still belongs to that session, so a mix-up in the scores can be fixed
// until the end of that day. Check-in stays closed; the next session takes over from the following day (or at once,
// when it is played that day).
export const scoreGraceSessionDateKey = (now: Date) => {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const key = dateKey(yesterday);
  if (targetSessionDateKey(yesterday) !== key || isSessionCancelled(key)) return null;
  return targetSessionDateKey(now) === dateKey(now) ? null : key;
};

// The session the home screen works on: yesterday's during its grace day, otherwise the coming one.
export const homeSessionDateKey = (now: Date) => scoreGraceSessionDateKey(now) ?? targetSessionDateKey(now);

export const SESSION_CANCELLED_STATE = "TUẦN NÀY NGHỈ";
export const SESSION_MOVED_STATE = "ĐÃ DỜI NGÀY";
export const SESSION_RETIMED_STATE = "ĐÃ ĐỔI GIỜ";

/** A session kept on its Saturday but played at another time. */
export const isRetimedSession = (key: string) => movedSessionChangeOn(key)?.originalDate === key;

export const sessionStateForDate = (now: Date) => {
  const today = dateKey(now);
  if (scoreGraceSessionDateKey(now)) return "ĐÃ DIỄN RA";
  const sessionDate = targetSessionDateKey(now);
  if (isSessionCancelled(sessionDate)) return SESSION_CANCELLED_STATE;
  if (today === sessionDate) return "ĐANG DIỄN RA";
  if (movedSessionChangeOn(sessionDate)) return isRetimedSession(sessionDate) ? SESSION_RETIMED_STATE : SESSION_MOVED_STATE;
  return isCheckinWindowOpenForDate(now) ? "CHƯA DIỄN RA" : "CHỜ THỨ TƯ";
};

/** The days sessions are played in a month: its Saturdays, moved where moved (into or out of the month), without the
 *  cancelled ones. */
export const sessionDatesOfMonth = (date: Date) => {
  const year = date.getFullYear();
  const month = date.getMonth();
  const keys = new Set<string>();
  // A Saturday of the week before or after can be moved into the month.
  for (let day = dateFromKey(saturdayOnOrAfterKey(dateKey(new Date(year, month, -6)))); day <= new Date(year, month + 1, 7); day.setDate(day.getDate() + 7)) {
    const saturday = dateKey(day);
    if (!isSessionCancelled(saturday)) keys.add(normalizeSessionDateKey(saturday));
  }
  return [...keys]
    .map(dateFromKey)
    .filter((sessionDate) => sessionDate.getMonth() === month && sessionDate.getFullYear() === year)
    .sort((a, b) => a.getTime() - b.getTime());
};

/** The month's last session (the one that must be scored before the month closes); its final Saturday when every
 *  session of the month was cancelled. */
export const lastSessionDateKeyOfMonth = (date: Date) => {
  const dates = sessionDatesOfMonth(date);
  if (dates.length) return dateKey(dates[dates.length - 1]);
  const finalSaturday = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  while (finalSaturday.getDay() !== 6) finalSaturday.setDate(finalSaturday.getDate() - 1);
  return dateKey(finalSaturday);
};

/** The days a session may be moved to: from today (a time still to come), after the previous session and before the
 *  next one. Its own Saturday is one of them: the same day at another time. */
export const moveChoicesFor = (originalDate: string, now: Date) => {
  const today = dateKey(now);
  const previous = normalizeSessionDateKey(addDaysKey(originalDate, -7));
  const next = normalizeSessionDateKey(addDaysKey(originalDate, 7));
  const keys: string[] = [];
  for (let offset = -6; offset <= 6; offset += 1) {
    const key = addDaysKey(originalDate, offset);
    if (key < today || key <= previous || key >= next) continue;
    if (changes.some((change) => change.originalDate !== originalDate && change.sessionDate === key)) continue;
    keys.push(key);
  }
  return keys;
};

/** The play times a session can be moved to. */
export const SESSION_TIME_CHOICES = ["05:30 – 07:30", "06:00 – 08:00", "06:30 – 08:30", "07:00 – 09:00", "07:30 – 09:30", "08:00 – 10:00", "08:30 – 10:30", "09:00 – 11:00", "14:00 – 16:00", "15:00 – 17:00", "16:00 – 18:00", "17:00 – 19:00", "18:00 – 20:00", "19:00 – 21:00", "20:00 – 22:00"];

const startMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The times still open on a day: today only those that start later than now. */
export const moveTimesOn = (key: string, now: Date) => key === dateKey(now)
  ? SESSION_TIME_CHOICES.filter((time) => startMinutes(time) > now.getHours() * 60 + now.getMinutes())
  : SESSION_TIME_CHOICES;

/** The days a session can still be moved to, with at least one time to come. None left: the week can only be cancelled. */
export const openMoveDaysFor = (originalDate: string, now: Date) => moveChoicesFor(originalDate, now).filter((key) => moveTimesOn(key, now).length > 0);

export const sessionWeekdayLabel = (date: Date) => {
  if (date.getDay() === 0) return "Chủ nhật";
  if (date.getDay() === 6) return "Thứ 7";
  return `Thứ ${date.getDay() + 1}`;
};

/** «Thứ 7 02/01», «Chủ nhật 03/01». */
export const sessionDayLabel = (key: string) => `${sessionWeekdayLabel(dateFromKey(key))} ${key.slice(8, 10)}/${key.slice(5, 7)}`;

export const sessionWeekInMonth = (date: Date) => Math.floor((date.getDate() - 1) / 7) + 1;

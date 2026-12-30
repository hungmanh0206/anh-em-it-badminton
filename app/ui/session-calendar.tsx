"use client";

import { useEffect, useMemo, useState } from "react";
import { lunarMonthLabel, lunarYearName, solarToLunar } from "@/lib/lunar";
import { dateKey, movedSessionChangeOn, sessionChangeFor, sessionDatesOfMonth, sessionDayLabel, sessionTimeFor } from "@/lib/session-dates";
import { backdropDismissProps } from "./modal";

export type CalendarSession = { date: string; matches: number; attendees: number };
type View = "month" | "week";
type DayInfo = { date: Date; key: string; inMonth: boolean };

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const WEEKDAY_NAMES = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const pad = (value: number) => String(value).padStart(2, "0");
const dayMonth = (date: Date) => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
const fullDate = (date: Date) => `${dayMonth(date)}/${date.getFullYear()}`;
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
// Weeks start on Monday, as Vietnamese calendars do.
const weekStart = (date: Date) => addDays(date, -((date.getDay() + 6) % 7));
const lunarShort = (date: Date) => {
  const lunar = solarToLunar(date);
  // The first day of a lunar month carries its month, the way paper calendars print it.
  return lunar.day === 1 ? `${lunar.day}/${lunarMonthLabel(lunar)}` : String(lunar.day);
};

/** The club calendar: solar and lunar dates by month or by week, with the club's sessions highlighted. */
/** `changesVersion`: changes when a session is moved or cancelled, so the coming days are worked out again. */
export function SessionCalendar({ today, sessions, changesVersion = 0, onClose }: { today: Date; sessions: CalendarSession[]; changesVersion?: number; onClose: () => void }) {
  const todayKey = dateKey(today);
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()));
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [motion, setMotion] = useState<"prev" | "next" | "">("");

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const days: DayInfo[] = useMemo(() => {
    if (view === "week") {
      const start = weekStart(cursor);
      return Array.from({ length: 7 }, (_, index) => { const date = addDays(start, index); return { date, key: dateKey(date), inMonth: true }; });
    }
    // Always six weeks, so the popup keeps its height from month to month.
    const start = weekStart(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
    return Array.from({ length: 42 }, (_, index) => { const date = addDays(start, index); return { date, key: dateKey(date), inMonth: date.getMonth() === cursor.getMonth() }; });
  }, [view, cursor]);

  // Played sessions come from the history; coming ones are the club's Saturdays (moved ones included) from today on.
  const played = useMemo(() => new Map(sessions.map((session) => [session.date, session])), [sessions]);
  const upcoming = useMemo(() => {
    const keys = new Set<string>();
    const months = new Set(days.map((day) => `${day.date.getFullYear()}-${day.date.getMonth()}`));
    months.forEach((month) => {
      const [year, index] = month.split("-").map(Number);
      sessionDatesOfMonth(new Date(year, index, 1)).forEach((date) => { const key = dateKey(date); if (key >= todayKey && !played.has(key)) keys.add(key); });
    });
    return keys;
    // changesVersion: sessionDatesOfMonth reads the moved / cancelled sessions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, played, todayKey, changesVersion]);
  const nextSessionKey = useMemo(() => {
    let found = "";
    for (let offset = 0; offset < 21 && !found; offset += 1) {
      const date = addDays(today, offset);
      const key = dateKey(date);
      if (sessionDatesOfMonth(date).some((session) => dateKey(session) === key)) found = key;
    }
    return found;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, changesVersion]);

  const move = (direction: -1 | 1) => {
    setMotion(direction < 0 ? "prev" : "next");
    setCursor((current) => view === "week" ? addDays(current, 7 * direction) : new Date(current.getFullYear(), current.getMonth() + direction, 1));
  };
  const goToday = () => {
    setMotion("");
    setCursor(new Date(today.getFullYear(), today.getMonth(), today.getDate()));
    setSelectedKey(todayKey);
  };
  const changeView = (next: View) => {
    if (next === view) return;
    setMotion("");
    // The week shown is the selected day's when it is in sight, otherwise the first week of the month.
    const selected = days.find((day) => day.key === selectedKey && day.inMonth);
    setCursor(next === "week" ? (selected?.date ?? new Date(cursor.getFullYear(), cursor.getMonth(), 1)) : new Date(cursor.getFullYear(), cursor.getMonth(), 1));
    setView(next);
  };

  const visible = days.filter((day) => day.inMonth);
  const first = visible[0].date;
  const last = visible[visible.length - 1].date;
  const title = view === "month"
    ? `Tháng ${cursor.getMonth() + 1}, ${cursor.getFullYear()}`
    : `${dayMonth(first)} – ${fullDate(last)}`;
  const lunarFirst = solarToLunar(first);
  const lunarLast = solarToLunar(last);
  const lunarTitle = lunarFirst.month === lunarLast.month && lunarFirst.leap === lunarLast.leap
    ? `Tháng ${lunarMonthLabel(lunarFirst)} năm ${lunarYearName(lunarFirst.year)}`
    : `Tháng ${lunarMonthLabel(lunarFirst)}${lunarFirst.year !== lunarLast.year ? ` ${lunarYearName(lunarFirst.year)}` : ""} – ${lunarMonthLabel(lunarLast)} năm ${lunarYearName(lunarLast.year)}`;

  // A Saturday whose session moved to another day or was cancelled, and the day a session moved to.
  const changeOf = (key: string) => {
    const change = sessionChangeFor(key);
    return change?.kind === "moved" && change.sessionDate !== key ? "moved-from" : change?.kind === "cancelled" ? "cancelled" : "";
  };
  const movedTo = (key: string) => Boolean(movedSessionChangeOn(key)) && !played.has(key);
  const stateOf = (key: string) => played.has(key) ? "played" : upcoming.has(key) ? (key === nextSessionKey ? "next" : "upcoming") : "";
  const sessionNote = (key: string) => {
    const session = played.get(key);
    if (session) return `Đã thi đấu · ${session.matches} trận · ${session.attendees} người`;
    const change = sessionChangeFor(key);
    if (change?.kind === "moved" && change.sessionDate && change.sessionDate !== key) return `Dời sang ${sessionDayLabel(change.sessionDate)}`;
    if (change?.kind === "cancelled") return "Đã hủy · tuần này nghỉ";
    const from = movedSessionChangeOn(key)?.originalDate;
    if (from === key && upcoming.has(key)) return `Đổi giờ · ${sessionTimeFor(key)}`;
    if (from && upcoming.has(key)) return key === todayKey ? `Hôm nay · dời từ ${sessionDayLabel(from)}` : `Dời từ ${sessionDayLabel(from)}`;
    if (key === nextSessionKey) return key === todayKey ? "Buổi thi đấu hôm nay" : "Buổi thi đấu sắp tới";
    if (upcoming.has(key)) return "Buổi thi đấu";
    return "";
  };
  const selected = days.find((day) => day.key === selectedKey)?.date ?? null;
  const selectedLunar = selected ? solarToLunar(selected) : null;
  const pageKey = `${view}-${dateKey(days[0].date)}`;

  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cal-title" {...backdropDismissProps(onClose)}>
    <section className={`cal-modal is-${view}`}>
      <header className="cal-header">
        <div className="cal-heading">
          <p className="eyebrow">LỊCH CLB</p>
          <h2 id="cal-title">{title}</h2>
          <p className="cal-lunar-title">Âm lịch: {lunarTitle}</p>
        </div>
        <button className="modal-close" onClick={onClose} aria-label="Đóng">×</button>
      </header>
      <div className="cal-toolbar">
        <div className="cal-views" role="tablist" aria-label="Kiểu xem">
          {(["month", "week"] as const).map((item) => <button key={item} role="tab" aria-selected={view === item} className={view === item ? "active" : ""} onClick={() => changeView(item)}>{item === "month" ? "Tháng" : "Tuần"}</button>)}
        </div>
        <div className="cal-nav">
          <button className="cal-arrow" onClick={() => move(-1)} aria-label={view === "month" ? "Tháng trước" : "Tuần trước"}><span aria-hidden="true">‹</span></button>
          <button className="cal-today" onClick={goToday}>Hôm nay</button>
          <button className="cal-arrow" onClick={() => move(1)} aria-label={view === "month" ? "Tháng sau" : "Tuần sau"}><span aria-hidden="true">›</span></button>
        </div>
      </div>

      <div className={`cal-page${motion ? ` slide-${motion}` : ""}`} key={pageKey}>
        {view === "month" ? <>
          <div className="cal-weekdays" aria-hidden="true">{WEEKDAYS.map((label) => <span key={label} className={label === "CN" ? "is-sunday" : label === "T7" ? "is-saturday" : ""}>{label}</span>)}</div>
          <div className="cal-grid" role="grid">
            {days.map((day) => {
              const state = stateOf(day.key);
              const lunar = solarToLunar(day.date);
              return <button
                key={day.key}
                role="gridcell"
                aria-selected={day.key === selectedKey}
                aria-label={`${WEEKDAY_NAMES[day.date.getDay()]} ${fullDate(day.date)}, âm lịch ${lunar.day}/${lunarMonthLabel(lunar)}${sessionNote(day.key) ? `, ${sessionNote(day.key)}` : ""}`}
                className={["cal-day", day.inMonth ? "" : "is-outside", day.key === todayKey ? "is-today" : "", day.key === selectedKey ? "is-selected" : "", state ? `is-${state}` : "", changeOf(day.key) ? `is-${changeOf(day.key)}` : "", movedTo(day.key) ? "is-moved" : "", day.date.getDay() === 0 ? "is-sunday" : "", lunar.day === 1 || lunar.day === 15 ? "is-lunar-mark" : ""].filter(Boolean).join(" ")}
                onClick={() => { setSelectedKey(day.key); if (!day.inMonth) { setMotion(day.date < cursor ? "prev" : "next"); setCursor(new Date(day.date.getFullYear(), day.date.getMonth(), 1)); } }}
              >
                <b>{day.date.getDate()}</b>
                <small>{lunarShort(day.date)}</small>
                {state && <i className="cal-dot" aria-hidden="true" />}
                {changeOf(day.key) === "moved-from" && <i className="cal-move-arrow" aria-hidden="true">{(sessionChangeFor(day.key)?.sessionDate ?? "") > day.key ? "→" : "←"}</i>}
              </button>;
            })}
          </div>
        </> : <ol className="cal-week">
          {days.map((day) => {
            const state = stateOf(day.key);
            const lunar = solarToLunar(day.date);
            const session = played.get(day.key);
            const change = changeOf(day.key);
            const tag = state === "played" ? "Đã đấu" : day.key === todayKey ? "Hôm nay" : change === "moved-from" ? "Đã dời" : change === "cancelled" ? "Nghỉ" : movedTo(day.key) ? "Buổi dời" : state ? "Thi đấu" : "";
            return <li key={day.key}>
              <div className={["cal-week-day", day.key === todayKey ? "is-today" : "", state ? `is-${state}` : "", change ? `is-${change}` : "", movedTo(day.key) ? "is-moved" : "", day.date.getDay() === 0 ? "is-sunday" : ""].filter(Boolean).join(" ")}>
                <span className="cal-week-date"><b>{day.date.getDate()}</b><small>{WEEKDAYS[(day.date.getDay() + 6) % 7]}</small></span>
                <span className="cal-week-copy">
                  <strong>{WEEKDAY_NAMES[day.date.getDay()]}, {fullDate(day.date)}</strong>
                  <em>Âm lịch {lunar.day}/{lunarMonthLabel(lunar)} {lunarYearName(lunar.year)}</em>
                  {session && <em className="cal-week-stats">{session.matches} trận · {session.attendees} người</em>}
                  {!session && sessionNote(day.key) && (change || movedTo(day.key)) && <em className="cal-week-stats">{sessionNote(day.key)}</em>}
                </span>
                {tag && <span className={`cal-week-tag${state ? "" : " is-plain"}`}>{tag}</span>}
              </div>
            </li>;
          })}
        </ol>}
      </div>

      <footer className="cal-footer">
        {view === "month" && selected && selectedLunar && <div className={`cal-detail${stateOf(selectedKey) ? ` is-${stateOf(selectedKey)}` : ""}${changeOf(selectedKey) ? ` is-${changeOf(selectedKey)}` : ""}${movedTo(selectedKey) ? " is-moved" : ""}`} aria-live="polite">
          <div>
            <strong>{WEEKDAY_NAMES[selected.getDay()]}, {fullDate(selected)}{selectedKey === todayKey ? " · Hôm nay" : ""}</strong>
            <span>Âm lịch: ngày {selectedLunar.day} tháng {lunarMonthLabel(selectedLunar)} năm {lunarYearName(selectedLunar.year)}</span>
          </div>
          {sessionNote(selectedKey) && <em>{sessionNote(selectedKey)}</em>}
        </div>}
        <ul className="cal-legend" aria-label="Chú thích">
          <li className="is-today">Hôm nay</li>
          <li className="is-next">Buổi sắp tới</li>
          <li className="is-played">Đã thi đấu</li>
          {days.some((day) => changeOf(day.key) === "moved-from" || movedTo(day.key)) && <li className="is-moved">Buổi đã dời</li>}
        </ul>
      </footer>
    </section>
  </div>;
}

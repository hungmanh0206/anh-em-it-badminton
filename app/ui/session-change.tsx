"use client";

import { onAppResume } from "@/app/ui/live";
import { useCallback, useEffect, useState } from "react";
import { backdropDismissProps } from "@/app/ui/modal";
import { supabase } from "@/lib/supabase";
import {
  dateFromKey,
  dateKey,
  DEFAULT_SESSION_TIME,
  moveTimesOn,
  SESSION_TIME_CHOICES,
  sessionChanges,
  sessionDayLabel,
  setSessionChanges,
  type SessionChange,
} from "@/lib/session-dates";

// «Dời buổi» / «Hủy buổi»: this week's session moved to another day or cancelled by Admin / Sub-admin. The changes
// live in table session_changes (migration 030); every screen reads them live, so a move shows everywhere at once.
// Styles: app/session-change.css.

type ChangeRow = { original_date: string; kind: "moved" | "cancelled"; session_date: string | null; session_time: string | null; changed_on: string };
export type SessionChangeRequest = { action: "move"; sessionDate: string; sessionTime: string } | { action: "cancel" } | { action: "undo" };

const CACHE_KEY = "aemit-session-changes-v1";
let channelSeq = 0;

const fromRow = (row: ChangeRow): SessionChange => ({ originalDate: row.original_date, kind: row.kind, sessionDate: row.session_date, sessionTime: row.session_time, changedOn: row.changed_on });

/** The moved / cancelled sessions, live. Fills the session-date registry; `version` changes whenever it does, so the
 *  screens that work out session dates render again. */
export function useSessionChanges(signedIn: boolean) {
  const [version, setVersion] = useState(0);

  const apply = useCallback((list: SessionChange[]) => {
    setSessionChanges(list);
    setVersion((current) => current + 1);
  }, []);

  const reload = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("session_changes").select("original_date, kind, session_date, session_time, changed_on").order("original_date");
    // Before migration 030 there is nothing to read: the usual Saturdays.
    if (error) return;
    const list = (data as ChangeRow[]).map(fromRow);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch { /* private mode */ }
    apply(list);
  }, [apply]);

  // The last known changes straight away, so a moved session does not show on Saturday for a moment first.
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) window.queueMicrotask(() => apply(JSON.parse(cached) as SessionChange[]));
    } catch { /* unreadable cache */ }
  }, [apply]);

  useEffect(() => {
    if (!supabase || !signedIn) return;
    const client = supabase;
    const channel = client.channel(`session-changes-live-${++channelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "session_changes" }, () => { void reload(); })
      // Also after a reconnect, for what changed meanwhile.
      .subscribe((status) => { if (status === "SUBSCRIBED") void reload(); });
    window.queueMicrotask(() => { void reload(); });
    const stopResume = onAppResume(() => { void reload(); });
    return () => { stopResume(); void client.removeChannel(channel); };
  }, [reload, signedIn]);

  /** Moves, cancels or restores this week's session (`originalDate` is its Saturday). Throws the message to show;
   *  returns the one to confirm with. */
  const send = async (originalDate: string, request: SessionChangeRequest) => {
    if (!supabase) {
      // Demo without a database: the change stays in this tab.
      const others = sessionChanges().filter((change) => change.originalDate !== originalDate && change.originalDate !== "2026-08-22");
      const today = new Date().toISOString().slice(0, 10);
      if (request.action === "undo") apply(others);
      else if (request.action === "cancel") apply([...others, { originalDate, kind: "cancelled", sessionDate: null, sessionTime: null, changedOn: today }]);
      else apply([...others, { originalDate, kind: "moved", sessionDate: request.sessionDate, sessionTime: request.sessionTime === DEFAULT_SESSION_TIME ? null : request.sessionTime, changedOn: today }]);
      return request.action === "move" ? `Đã dời buổi sang ${sessionDayLabel(request.sessionDate)}.` : request.action === "cancel" ? "Đã hủy buổi. Tuần này nghỉ." : "Đã hoàn tác.";
    }
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error("Bạn cần đăng nhập lại.");
    let response: Response;
    try {
      response = await fetch("/api/session-change", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify(request) });
    } catch {
      throw new Error("Không lưu được. Kiểm tra mạng rồi thử lại.");
    }
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
    if (!response.ok) throw new Error(payload.error || "Không lưu được thay đổi buổi chơi.");
    await reload();
    return payload.message || "Đã lưu.";
  };

  return { version, send };
}

const WEEKDAY_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
// The times clubs usually book; a time saved earlier that is not here is added to the list.

const Chevron = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
const InfoIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 11v6M12 7.5v.1" /></svg>;
const MoveIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4M10 15h5M13 13l2 2-2 2" /></svg>;

/** «Dời từ Thứ 7 02/01», under the title of a moved session. */
export function SessionMovedPill({ originalDate, retimed }: { originalDate: string; retimed?: boolean }) {
  return retimed
    ? <span className="sc-pill">Đổi giờ từ <s>{DEFAULT_SESSION_TIME}</s></span>
    : <span className="sc-pill">Dời từ <s>{sessionDayLabel(originalDate)}</s></span>;
}

/** Admin / Sub-admin, beside the session's time: opens the window to move (or cancel) it. */
export function SessionChangeButton({ moved, onClick }: { moved: boolean; onClick: () => void }) {
  return <button type="button" className="sc-open" onClick={onClick}><MoveIcon /><span>{moved ? "Đổi ngày giờ" : "Dời / hủy buổi"}</span></button>;
}

/** The window to move this week's session: the new day, its time and court. */
export function SessionMoveModal({ originalDate, current, choices, now, onSave, onUndo, onCancelSession, onClose }: {
  originalDate: string;
  now: Date;
  /** Where the session is now, when it was moved already. */
  current: { sessionDate: string; sessionTime: string } | null;
  choices: string[];
  onSave: (sessionDate: string, sessionTime: string, changeCourt: boolean) => Promise<void>;
  onUndo: () => Promise<void>;
  onCancelSession: () => void;
  onClose: () => void;
}) {
  const todayKey = dateKey(now);
  // Only times still to come: today keeps the slots that start later than now.
  const timesFor = (key: string) => moveTimesOn(key, now);
  const days = choices.filter((key) => timesFor(key).length > 0);
  // Back to its Saturday at the usual time, while that is still to come.
  const canUndo = originalDate >= todayKey && timesFor(originalDate).includes(DEFAULT_SESSION_TIME);
  // Where the session is now: what saving must change (the day, the time or both).
  const currentDay = current?.sessionDate ?? originalDate;
  const currentTime = current?.sessionTime ?? DEFAULT_SESSION_TIME;
  const [day, setDay] = useState(current?.sessionDate ?? "");
  // Every field is required: a new move starts empty, an edit starts from what was saved.
  const [time, setTime] = useState(current ? currentTime : "");
  const [court, setCourt] = useState<"" | "keep" | "change">(current ? "keep" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState<{ day?: string; time?: string; court?: string }>({});
  const offered = day ? timesFor(day) : SESSION_TIME_CHOICES;
  const times = !time || offered.includes(time) || day === todayKey ? offered : [...offered, time].sort();
  const clearMissing = (field: "day" | "time" | "court") => setMissing((was) => (was[field] ? { ...was, [field]: undefined } : was));
  const pickDay = (key: string) => {
    setDay(key);
    setError("");
    clearMissing("day");
    // A time that has passed today is cleared: the admin picks one still to come.
    if (key === todayKey && time && !timesFor(key).includes(time)) setTime("");
  };
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được thay đổi buổi chơi.");
      setBusy(false);
    }
  };
  const save = () => {
    const need = {
      day: day ? undefined : "Chọn ngày cho buổi chơi.",
      time: time ? undefined : "Chọn giờ chơi.",
      court: court ? undefined : "Chọn sân: giữ sân cũ hoặc đổi sân.",
    };
    setMissing(need);
    if (need.day || need.time || need.court) return setError("");
    if (day === currentDay && time === currentTime) return setError(`Buổi đang ở ${sessionDayLabel(day)}, ${time} rồi. Chọn ngày hoặc giờ khác.`);
    void run(() => onSave(day, time, court === "change"));
  };
  const close = () => { if (!busy) onClose(); };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Dời buổi ${sessionDayLabel(originalDate)}`} {...backdropDismissProps(close)}>
    <form className="checkin-modal venue-modal sc-modal" noValidate onSubmit={(event) => { event.preventDefault(); save(); }}>
      <button type="button" className="modal-close" onClick={close} aria-label="Đóng">×</button>
      <h2>Dời buổi {sessionDayLabel(originalDate)}</h2>
      <p className="venue-when">Chọn ngày và giờ ae đã thống nhất. Giữ ngày cũ, đổi giờ cũng được.</p>
      {days.length > 0 && <p className="sc-label" id="sc-days">Ngày <i aria-hidden="true">*</i></p>}
      {!days.length && <p className="sc-info is-warn" role="status"><InfoIcon /><span>Tuần này hết ngày để dời: không còn ngày, giờ nào trước buổi kế tiếp. Ae không chơi được thì hủy buổi này.</span></p>}
      {days.length > 0 && <div className={`sc-days${missing.day ? " is-invalid" : ""}`} role="radiogroup" aria-labelledby="sc-days" aria-required="true" aria-invalid={Boolean(missing.day)} aria-describedby={missing.day ? "sc-day-error" : undefined}>
        {days.map((key) => {
          const date = dateFromKey(key);
          const note = key === originalDate ? "Ngày cũ" : key === todayKey ? "Hôm nay" : `Tháng ${date.getMonth() + 1}`;
          return <button type="button" key={key} role="radio" aria-checked={day === key} disabled={busy} className={`${key === originalDate ? "is-old" : ""}${date.getDay() === 0 ? " is-sunday" : ""}`} onClick={() => pickDay(key)} aria-label={`${sessionDayLabel(key)}, ${note}`}>
            <small>{WEEKDAY_SHORT[date.getDay()]}</small><b>{key.slice(8, 10)}</b><em>{note}</em>
          </button>;
        })}
      </div>}
      {missing.day && <p className="sc-field-error" id="sc-day-error" role="alert">{missing.day}</p>}
      {days.length > 0 && <>
      <p className="sc-label">Giờ và sân <i aria-hidden="true">*</i></p>
      <div className="sc-fields">
        <div className="sc-field-wrap">
          <label className={`sc-field${missing.time ? " is-invalid" : ""}`}><span>Giờ chơi</span><b className={time ? undefined : "is-empty"}>{time || "Chọn giờ"}</b><Chevron />
            <select value={time} required aria-invalid={Boolean(missing.time)} aria-describedby={missing.time ? "sc-time-error" : undefined} onChange={(event) => { setTime(event.target.value); setError(""); clearMissing("time"); }} disabled={busy} aria-label="Giờ chơi">
              <option value="" disabled>Chọn giờ</option>
              {times.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          {missing.time && <p className="sc-field-error" id="sc-time-error" role="alert">{missing.time}</p>}
        </div>
        <div className="sc-field-wrap">
          <label className={`sc-field${missing.court ? " is-invalid" : ""}`}><span>Sân</span><b className={court ? undefined : "is-empty"}>{court === "change" ? "Đổi sân sau khi lưu" : court === "keep" ? "Giữ sân cũ" : "Chọn sân"}</b><Chevron />
            <select value={court} required aria-invalid={Boolean(missing.court)} aria-describedby={missing.court ? "sc-court-error" : undefined} onChange={(event) => { setCourt(event.target.value as "keep" | "change"); clearMissing("court"); }} disabled={busy} aria-label="Sân">
              <option value="" disabled>Chọn sân</option>
              <option value="keep">Giữ sân cũ</option><option value="change">Đổi sân sau khi lưu</option>
            </select>
          </label>
          {missing.court && <p className="sc-field-error" id="sc-court-error" role="alert">{missing.court}</p>}
        </div>
      </div>
      <p className="sc-info"><InfoIcon /><span>{day && time ? <>Ae sẽ điểm danh lại cho <b>{sessionDayLabel(day)}, {time}</b>. Bot báo lên nhóm Zalo ngay khi lưu.</> : "Ae sẽ điểm danh lại cho ngày giờ mới. Bot báo lên nhóm Zalo ngay khi lưu."}</span></p>
      </>}
      {error && <p className="venue-error" role="alert">{error}</p>}
      <div className="sc-links">
        {current && canUndo && <button type="button" className="venue-usual" disabled={busy} onClick={() => void run(onUndo)}>Hoàn tác: về lại {sessionDayLabel(originalDate)}</button>}
        <button type="button" className="venue-usual sc-danger-text" disabled={busy} onClick={onCancelSession}>Không chốt được ngày? Hủy buổi này</button>
      </div>
      <div className="venue-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>Hủy</button><button type="submit" className="primary" disabled={busy || !days.length}>{busy ? "Đang lưu…" : "Lưu"}</button></div>
    </form>
  </div>;
}

/** Asks before cancelling this week's session. */
export function SessionCancelDialog({ originalDate, onConfirm, onClose }: { originalDate: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const month = dateFromKey(originalDate).getMonth() + 1;
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await onConfirm(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không hủy được buổi chơi.");
      setBusy(false);
    }
  };
  const close = () => { if (!busy) onClose(); };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Hủy buổi ${sessionDayLabel(originalDate)}`} {...backdropDismissProps(close)}>
    <section className="confirm-modal sc-cancel">
      <span className="sc-cancel-icon" aria-hidden="true">!</span>
      <h2>Hủy buổi {sessionDayLabel(originalDate)}?</h2>
      <p>Ae không chơi tuần này. Buổi không tính vào tháng {month}, điểm danh của tuần này bị xóa. Bot sẽ báo lên nhóm Zalo.</p>
      {error && <p className="sc-error" role="alert">{error}</p>}
      <div className="modal-actions confirm-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>Không</button><button type="button" className="primary photo-danger" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>{busy ? "Đang hủy…" : "Hủy buổi"}</button></div>
    </section>
  </div>;
}

/** The session card of a cancelled week: when the club plays next. */
export function SessionCancelledCopy({ originalDate, nextLabel, canManage, onUndo }: { originalDate: string; nextLabel: string; canManage: boolean; onUndo: () => void }) {
  return <div className="hero-copy sc-off">
    <span className="live-dot">● ĐÃ HỦY</span>
    <h2>Tuần này nghỉ</h2>
    <p>Buổi {sessionDayLabel(originalDate)} đã hủy, không tính vào tháng.</p>
    <p className="sc-next">Buổi tiếp theo: <b>{nextLabel}</b></p>
    {canManage && <button type="button" className="sc-open" onClick={onUndo}><span>Hoàn tác, vẫn chơi {sessionDayLabel(originalDate)}</span></button>}
  </div>;
}

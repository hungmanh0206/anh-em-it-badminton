"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { GlassSelect } from "./glass-select";

// "Mục tiêu tháng" on a member's page: their goal for the month in progress, how far along it is, and the AI's comment.
// Only the member sets, changes or removes their own; everyone else just sees it (nothing shows when there is none).
// /api/member-goal. Styles: app/member-goal.css (classes start "goal-").

type Kind = "elo" | "level1" | "wins" | "winrate" | "attendance";
type Goal = { kind: Kind; target: number | null; current: number; goalValue: number; done: boolean; detail: string; progress: number };

const KINDS: { value: Kind; label: string; unit?: string; placeholder?: string }[] = [
  { value: "elo", label: "Đạt mốc ELO", unit: "ELO", placeholder: "1100" },
  { value: "level1", label: "Lên Level 1 (top 6 ELO)" },
  { value: "wins", label: "Số trận thắng trong tháng", unit: "trận", placeholder: "8" },
  { value: "winrate", label: "Tỉ lệ thắng trong tháng", unit: "%", placeholder: "60" },
  { value: "attendance", label: "Số buổi đi trong tháng", unit: "buổi", placeholder: "4" },
];

const goalTitle = (goal: Goal) => goal.kind === "elo" ? `Đạt ELO ${goal.goalValue}`
  : goal.kind === "level1" ? "Lên Level 1"
  : goal.kind === "wins" ? `Thắng ${goal.goalValue} trận`
  : goal.kind === "winrate" ? `Tỉ lệ thắng ≥ ${goal.goalValue}%`
  : `Đi ${goal.goalValue} buổi`;

async function headers() {
  const { data: { session } } = await supabase!.auth.getSession();
  return { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) };
}

export function MemberGoal({ memberId, isOwn, monthLabel }: { memberId: string; isOwn: boolean; monthLabel: string }) {
  const [goal, setGoal] = useState<Goal | null>(null);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<Kind>("elo");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [thinking, setThinking] = useState(false);

  // Bumped after a save, to read the goal again.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      const ask = async (withNote: boolean) => {
        const response = await fetch(`/api/member-goal?memberId=${memberId}${withNote ? "&note=1" : ""}`, { headers: await headers() }).catch(() => null);
        return await response?.json().catch(() => null) as { goal?: Goal | null; note?: string | null } | null;
      };
      const first = await ask(false);
      if (cancelled || !first) return;
      setGoal(first.goal ?? null);
      setNote(first.note ?? "");
      setLoaded(true);
      if (!first.goal) return;
      // The comment is brought up to date after the numbers show.
      setThinking(true);
      const second = await ask(true);
      if (cancelled) return;
      setThinking(false);
      if (second?.note) setNote(second.note);
    })();
    return () => { cancelled = true; };
  }, [memberId, tick]);
  useEffect(() => {
    if (!confirmRemove) return;
    const timer = window.setTimeout(() => setConfirmRemove(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmRemove]);

  if (!loaded || (!goal && !isOwn)) return null;
  const spec = KINDS.find((item) => item.value === kind)!;
  const save = async () => {
    setBusy(true);
    setNotice("");
    const response = await fetch("/api/member-goal", { method: "PUT", headers: await headers(), body: JSON.stringify({ kind, target: spec.unit ? Number(target) : null }) }).catch(() => null);
    const result = await response?.json().catch(() => ({})) as { error?: string };
    setBusy(false);
    if (!response?.ok) { setNotice(result?.error || "Chưa lưu được, thử lại sau nhé."); return; }
    setEditing(false);
    setNote("");
    setTick((value) => value + 1);
  };
  const remove = async () => {
    setBusy(true);
    await fetch("/api/member-goal", { method: "DELETE", headers: await headers() }).catch(() => null);
    setBusy(false);
    setConfirmRemove(false);
    setGoal(null);
    setNote("");
  };
  const startEdit = () => {
    setKind(goal?.kind ?? "elo");
    setTarget(goal?.target ? String(goal.target) : "");
    setNotice("");
    setEditing(true);
  };

  const showForm = isOwn && (editing || !goal);
  return <section className="panel goal-panel">
    <div className="panel-head"><div>
      <h2>Mục tiêu {monthLabel.toLowerCase()}</h2>
      <p>{isOwn ? "Đặt một mục tiêu cho tháng này, AI sẽ theo dõi tiến độ cùng bạn." : "Mục tiêu tự đặt cho tháng này."}</p>
    </div></div>
    <div className="goal-body">
      {showForm ? <div className="goal-form">
        <GlassSelect value={kind} options={KINDS.map(({ value, label }) => ({ value, label }))} onChange={(next) => setKind(next as Kind)} ariaLabel="Loại mục tiêu" />
        {spec.unit && <label className="goal-target"><input inputMode="numeric" value={target} onChange={(event) => setTarget(event.target.value.replace(/[^\d]/g, "").slice(0, 4))} placeholder={spec.placeholder} aria-label="Mục tiêu" /><span>{spec.unit}</span></label>}
        <div className="goal-form-actions">
          {goal && <button type="button" className="soft-btn" onClick={() => setEditing(false)} disabled={busy}>Huỷ</button>}
          <button type="button" className="primary" onClick={() => void save()} disabled={busy || (Boolean(spec.unit) && !target)}>{busy ? "Đang lưu…" : goal ? "Lưu mục tiêu" : "Đặt mục tiêu"}</button>
        </div>
      </div> : goal && <>
        <div className="goal-head">
          <b>{goalTitle(goal)}</b>
          {goal.done && <span className="goal-done">Đã đạt</span>}
          {isOwn && <span className="goal-actions">
            <button type="button" onClick={startEdit}>Sửa</button>
            <button type="button" className={confirmRemove ? "is-danger" : ""} onClick={() => (confirmRemove ? void remove() : setConfirmRemove(true))} disabled={busy}>{confirmRemove ? "Chắc chắn xoá?" : "Xoá"}</button>
          </span>}
        </div>
        <span className="goal-track" aria-hidden="true"><i style={{ "--goal-pct": `${Math.round(goal.progress * 100)}%` } as CSSProperties} /></span>
        <p className="goal-detail">{goal.detail}</p>
        {(note || thinking) && <p className={`goal-note${!note ? " is-busy" : ""}`}><span className="app-icon app-icon-ai" aria-hidden="true" /><span>{note || "AI đang xem tiến độ…"}</span></p>}
      </>}
      {notice && <p className="goal-notice">{notice}</p>}
    </div>
  </section>;
}

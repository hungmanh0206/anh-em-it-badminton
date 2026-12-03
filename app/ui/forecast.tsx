"use client";

import { type CSSProperties, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AiReview, type AiReviewLabels } from "./ai-review";

// Xếp hạng › Bảng xếp hạng, the month in progress: each member's chance to be champion (/api/month-race, worked out
// by playing the rest of the month thousands of times) and a short AI comment, kept live for everyone.
// Styles: app/predictions.css (classes start "race-").

type Race = { month: string; sessionsLeft: number; runs: number; rows: { name: string; username: string; points: number; chance: number }[] };

const RACE_NOTE_LABELS: AiReviewLabels = {
  title: "Bình luận cuộc đua",
  write: "Bình luận",
  rewrite: "Bình luận lại",
  writing: "Đang bình luận...",
  writingText: "AI đang xem cuộc đua và viết bình luận...",
  empty: "Chưa có bình luận. Bấm Bình luận để AI nhận xét cuộc đua vô địch.",
  remove: "Xoá bình luận",
  failed: "Chưa bình luận được, thử lại sau nhé.",
};

const pct = (value: number) => (value >= 99.95 ? "100%" : value > 0 && value < 1 ? "<1%" : `${value.toLocaleString("vi-VN", { maximumFractionDigits: value < 10 ? 1 : 0 })}%`);
let raceChannelSeq = 0;

/** `refreshKey` changes whenever the month's standings do, so the chances follow every saved score. */
export function MonthRace({ refreshKey }: { refreshKey: string }) {
  const [race, setRace] = useState<Race | null>(null);
  const [note, setNote] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) return;
      const response = await fetch("/api/month-race", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: "{}" }).catch(() => null);
      const result = await response?.json().catch(() => null) as { race?: Race | null; content?: string | null } | null;
      if (cancelled || !result) return;
      setRace(result.race ?? null);
      if (typeof result.content === "string") setNote(result.content);
    })();
    return () => { cancelled = true; };
  }, [refreshKey]);

  // The comment, live: the server writes it after the reply, and anyone may rewrite or remove it.
  const month = race?.month;
  useEffect(() => {
    if (!supabase || !month) return;
    const client = supabase;
    const channel = client
      .channel(`race-note-live-${++raceChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes", filter: `key=eq.race:${month}` }, (change) => {
        setNote(change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? ""));
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [month]);

  if (!race || !race.rows.length) return null;
  const contenders = race.rows.filter((row) => row.chance > 0);
  const shown = showAll ? race.rows : contenders.slice(0, 5);
  const hidden = race.rows.length - shown.length;
  return <section className="panel race-panel">
    <div className="panel-head"><div>
      <h2>Dự đoán vô địch tháng</h2>
      <p>{race.sessionsLeft > 0
        ? `Giả lập ${race.runs.toLocaleString("vi-VN")} lần ${race.sessionsLeft} buổi còn lại theo ELO và tỉ lệ đi đều của từng người. Chỉ là dự đoán, sân đấu mới quyết định.`
        : "Tháng không còn buổi nào: người đang dẫn đầu sẽ là nhà vô địch khi BXH được chốt."}</p>
    </div></div>
    <div className="race-body">
      <ol className="race-list">
        {shown.map((row) => <li key={row.username || row.name} className="race-row">
          <b>{row.name}</b>
          <span className="race-track" aria-hidden="true"><i style={{ "--race-pct": `${Math.max(0, Math.min(100, row.chance))}%` } as CSSProperties} /></span>
          <em>{pct(row.chance)}</em>
        </li>)}
      </ol>
      {(hidden > 0 || showAll) && <button type="button" className="st-more race-more" onClick={() => setShowAll(!showAll)}>{showAll ? "Thu gọn" : `Xem cả ${race.rows.length} người`}</button>}
      <AiReview className="race-note" text={note} endpoint="/api/month-race" payload={{}} forcePayload labels={RACE_NOTE_LABELS} onChange={setNote} />
    </div>
  </section>;
}

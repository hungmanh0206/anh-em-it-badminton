"use client";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { RevealText } from "./reveal-text";

// Styles: app/session-recap.css (classes start "ai-review").

// AI-written text (a session's review, a month's summary). Every signed-in member can write, rewrite or remove it
// (removed stays removed until someone asks again); the parent keeps `text` live, so everyone sees each change.
export type AiReviewLabels = { title: string; write: string; rewrite: string; writing: string; writingText: string; empty: string; remove: string; failed: string };
export function AiReview({ text, endpoint, payload, labels, onChange, className = "", forcePayload = false, pending = false, children }: { children?: ReactNode; forcePayload?: boolean; pending?: boolean; text: string; endpoint: string; payload: Record<string, unknown>; labels: AiReviewLabels; onChange: (text: string) => void; className?: string }) {
  const [busy, setBusy] = useState<"" | "write" | "remove">("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState("");
  // Text there when the block opened shows at once; text that arrives later (just written, or loaded) is written out.
  const [firstText] = useState(text);
  useEffect(() => {
    if (!confirmRemove) return;
    const timer = window.setTimeout(() => setConfirmRemove(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmRemove]);
  const call = async (method: "POST" | "DELETE") => {
    if (!supabase || busy) return;
    setBusy(method === "POST" ? "write" : "remove");
    setNotice("");
    try {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json", ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
        // The button always asks for a fresh text; some routes need that said (`force`).
        body: JSON.stringify(method === "POST" && forcePayload ? { ...payload, force: true } : payload),
      });
      const result = await response.json().catch(() => ({})) as { content?: string; error?: string };
      if (!response.ok) setNotice(result.error || labels.failed);
      else if (method === "DELETE") onChange("");
      else if (result.content) onChange(result.content);
      else setNotice(labels.failed);
    } catch {
      setNotice(labels.failed);
    } finally {
      setBusy("");
      setConfirmRemove(false);
    }
  };
  const writing = busy === "write" || pending;
  return <section className={`ai-review${writing ? " is-busy" : ""}${className ? ` ${className}` : ""}`} aria-live="polite">
    <div className="ai-review-head">
      <h3 className="ai-review-title"><span className="app-icon app-icon-ai" aria-hidden="true" />{labels.title}</h3>
      <div className="ai-review-actions">
        {text && <button type="button" className={confirmRemove ? "is-danger" : ""} onClick={() => (confirmRemove ? void call("DELETE") : setConfirmRemove(true))} disabled={Boolean(busy)}>{busy === "remove" ? "Đang xoá..." : confirmRemove ? "Chắc chắn xoá?" : labels.remove}</button>}
        <button type="button" onClick={() => void call("POST")} disabled={Boolean(busy) || pending}>{writing ? labels.writing : text ? labels.rewrite : labels.write}</button>
      </div>
    </div>
    {text ? <p className="ai-review-text"><RevealText text={text} animate={text !== firstText} /></p> : <p className="ai-review-empty">{writing ? labels.writingText : labels.empty}</p>}
    {notice && <p className="ai-review-notice">{notice}</p>}
    {children}
  </section>;
}

export const SESSION_REVIEW_LABELS: AiReviewLabels = {
  title: "Đánh giá buổi đấu",
  write: "Đánh giá",
  rewrite: "Đánh giá lại",
  writing: "Đang đánh giá...",
  writingText: "AI đang xem kết quả và viết đánh giá...",
  empty: "Buổi này chưa có đánh giá. Bấm Đánh giá để AI nhận xét từ kết quả các trận.",
  remove: "Xoá đánh giá",
  failed: "Chưa đánh giá được, thử lại sau nhé.",
};

export const MONTH_SUMMARY_LABELS: AiReviewLabels = {
  title: "Tổng kết tháng",
  write: "Tổng kết",
  rewrite: "Tổng kết lại",
  writing: "Đang tổng kết...",
  writingText: "AI đang xem BXH và viết tổng kết tháng...",
  empty: "Tháng này chưa có tổng kết. Bấm Tổng kết để AI viết từ BXH và các trận trong tháng.",
  remove: "Xoá tổng kết",
  failed: "Chưa tổng kết được, thử lại sau nhé.",
};

export const MEMBER_FORM_LABELS: AiReviewLabels = {
  title: "Nhận xét phong độ",
  write: "Nhận xét",
  rewrite: "Nhận xét lại",
  writing: "Đang nhận xét...",
  writingText: "AI đang xem số liệu và viết nhận xét phong độ...",
  empty: "Chưa có nhận xét. Bấm Nhận xét để AI nhận xét phong độ từ các trận đã đấu.",
  remove: "Xoá nhận xét",
  failed: "Chưa nhận xét được, thử lại sau nhé.",
};

let memberChannelSeq = 0;

// A member's form comment on their page (mounted with key={memberId}, so each member starts empty): read from member_recaps, kept live, and written on its own the first time
// (or after the member's results changed) — the server decides, so opening the page twice costs no second AI call.
export function MemberFormReview({ memberId, findings }: { memberId: string; findings?: ReactNode }) {
  const [text, setText] = useState("");
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void client.from("member_recaps").select("content").eq("member_id", memberId).maybeSingle().then(({ data }) => {
      if (!cancelled && data) setText((data as { content: string }).content);
    });
    // Ask the server to bring it up to date; it only calls the AI when there is none yet or the results changed.
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (cancelled || !session?.access_token) return;
      setAuto(true);
      try {
        const response = await fetch("/api/member-recap", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ memberId }),
        });
        const result = await response.json().catch(() => ({})) as { content?: string };
        if (!cancelled && response.ok && typeof result.content === "string") setText(result.content);
      } catch {
        // Quietly keep what is there; the button is still available.
      } finally {
        if (!cancelled) setAuto(false);
      }
    })();
    const channel = client
      .channel(`member-recap-live-${memberId}-${++memberChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "member_recaps", filter: `member_id=eq.${memberId}` }, (change) => {
        setText(change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? ""));
      })
      .subscribe();
    return () => { cancelled = true; void client.removeChannel(channel); };
  }, [memberId]);
  return <AiReview className="st-member-review" text={text} endpoint="/api/member-recap" payload={{ memberId }} forcePayload labels={MEMBER_FORM_LABELS} onChange={setText} pending={auto && !text}>{findings}</AiReview>;
}

export const SESSION_PREVIEW_LABELS: AiReviewLabels = {
  title: "Nhận định trước trận",
  write: "Nhận định",
  rewrite: "Nhận định lại",
  writing: "Đang nhận định...",
  writingText: "AI đang xem lịch và ELO để nhận định buổi đấu...",
  empty: "Chưa có nhận định. Bấm Nhận định để AI xem lịch và đoán trận nào đáng xem nhất.",
  remove: "Xoá nhận định",
  failed: "Chưa nhận định được, thử lại sau nhé.",
};

let previewChannelSeq = 0;

// The preview above a session's schedule (mounted with key={sessionId + line-up}): read from ai_notes, kept live, and
// written on its own once the line-up is complete — the server only calls the AI when there is none for this line-up.
export function SessionPreviewCard({ sessionId, lineup }: { sessionId: string; lineup: { a: [string, string]; b: [string, string] }[] }) {
  const [text, setText] = useState("");
  const [auto, setAuto] = useState(false);
  const key = `preview:${sessionId}`;
  const lineupJson = JSON.stringify(lineup);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void client.from("ai_notes").select("content").eq("key", key).maybeSingle().then(({ data }) => {
      if (!cancelled && data) setText((data as { content: string }).content);
    });
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (cancelled || !session?.access_token) return;
      setAuto(true);
      try {
        const response = await fetch("/api/session-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ sessionId, lineup: JSON.parse(lineupJson) }),
        });
        const result = await response.json().catch(() => ({})) as { content?: string };
        if (!cancelled && response.ok && typeof result.content === "string") setText(result.content);
      } catch {
        // Quietly keep what is there; the button is still available.
      } finally {
        if (!cancelled) setAuto(false);
      }
    })();
    const channel = client
      .channel(`session-preview-live-${sessionId}-${++previewChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes", filter: `key=eq.${key}` }, (change) => {
        setText(change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? ""));
      })
      .subscribe();
    return () => { cancelled = true; void client.removeChannel(channel); };
  }, [key, sessionId, lineupJson]);
  return <AiReview className="match-preview" text={text} endpoint="/api/session-preview" payload={{ sessionId, lineup }} forcePayload labels={SESSION_PREVIEW_LABELS} onChange={setText} pending={auto && !text} />;
}

let monthChannelSeq = 0;

// The month's summary at the top of History (mounted with key={month}): read from month_recaps, kept live, and written
// on its own when there is none yet or the month's results changed (a running summary while the month is in progress).
export function MonthSummaryCard({ month }: { month: string }) {
  const [text, setText] = useState("");
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void client.from("month_recaps").select("content").eq("month", month).maybeSingle().then(({ data }) => {
      if (!cancelled && data) setText((data as { content: string }).content);
    });
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (cancelled || !session?.access_token) return;
      setAuto(true);
      try {
        const response = await fetch("/api/month-recap", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ month }) });
        const result = await response.json().catch(() => ({})) as { content?: string };
        if (!cancelled && response.ok && typeof result.content === "string") setText(result.content);
      } catch {
        // Quietly keep what is there; the button is still available.
      } finally {
        if (!cancelled) setAuto(false);
      }
    })();
    const channel = client
      .channel(`month-summary-live-${month}-${++monthChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "month_recaps", filter: `month=eq.${month}` }, (change) => {
        setText(change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? ""));
      })
      .subscribe();
    return () => { cancelled = true; void client.removeChannel(channel); };
  }, [month]);
  return <AiReview className="history-month-summary" text={text} endpoint="/api/month-recap" payload={{ month }} forcePayload labels={MONTH_SUMMARY_LABELS} onChange={setText} pending={auto && !text} />;
}

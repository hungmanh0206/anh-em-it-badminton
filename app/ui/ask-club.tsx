"use client";

import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { backdropDismissProps, Presence } from "./modal";

// "Hỏi AI": a floating button (bottom right, above the phone tab bar) opening a chat about the club — results, rankings,
// ELO, rules. Answers come from /api/ask (lib/club-ask.ts). The conversation lives while the app is open.
// Styles: app/ask-club.css (classes start "ask-").

type Turn = { role: "user" | "assistant"; content: string; failed?: boolean };

const SUGGESTIONS = [
  "Tháng này ai đang dẫn đầu BXH?",
  "Mình hợp đánh cặp với ai nhất?",
  "Ai là đối thủ khó chơi nhất của mình?",
  "ELO được tính thế nào?",
];

// The model writes plain text, sometimes with **bold**; show the bold, drop the stars.
function AnswerText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => (part.startsWith("**") && part.endsWith("**") ? <b key={index}>{part.slice(2, -2)}</b> : part))}</>;
}

function AskPanel({ turns, setTurns, onClose }: { turns: Turn[]; setTurns: (update: (current: Turn[]) => Turn[]) => void; onClose: () => void }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  // Newest message in sight.
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [turns, busy]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy || !supabase) return;
    const history = turns.filter((turn) => !turn.failed);
    setTurns((current) => [...current, { role: "user", content: text }]);
    setDraft("");
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ turns: [...history, { role: "user", content: text }].map(({ role, content }) => ({ role, content })) }),
      });
      const result = await response.json().catch(() => ({})) as { answer?: string; error?: string };
      setTurns((current) => [...current, response.ok && result.answer ? { role: "assistant", content: result.answer } : { role: "assistant", content: result.error || "Chưa trả lời được, bạn thử lại sau nhé.", failed: true }]);
    } catch {
      setTurns((current) => [...current, { role: "assistant", content: "Không kết nối được máy chủ, bạn thử lại sau nhé.", failed: true }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter starts a new line (and an IME still composing a word keeps its Enter).
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(draft);
    }
  };

  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ask-title" {...backdropDismissProps(onClose)}>
    <section className="ask-modal">
      <header className="ask-header">
        <span className="app-icon app-icon-ai" aria-hidden="true" />
        <div>
          <h2 id="ask-title">Hỏi AI về CLB</h2>
          <p>Kết quả, BXH, ELO, đồng đội, thể lệ… cứ hỏi tự nhiên.</p>
        </div>
        <button className="modal-close" onClick={onClose} aria-label="Đóng">×</button>
      </header>

      <div className="ask-list" ref={listRef} aria-live="polite">
        {turns.length === 0 && <div className="ask-empty">
          <p>Gợi ý để bắt đầu:</p>
          <div className="ask-suggestions">{SUGGESTIONS.map((suggestion) => <button key={suggestion} type="button" onClick={() => void ask(suggestion)}>{suggestion}</button>)}</div>
        </div>}
        {turns.map((turn, index) => <div key={index} className={`ask-bubble is-${turn.role}${turn.failed ? " is-failed" : ""}`}>{turn.role === "assistant" ? <AnswerText text={turn.content} /> : turn.content}</div>)}
        {busy && <div className="ask-bubble is-assistant is-typing" aria-label="AI đang trả lời"><i /><i /><i /></div>}
      </div>

      <form className="ask-form" onSubmit={(event) => { event.preventDefault(); void ask(draft); }}>
        <textarea ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} placeholder="Nhập câu hỏi…" rows={1} maxLength={1000} aria-label="Câu hỏi" autoFocus />
        <button type="submit" className="ask-send" disabled={busy || !draft.trim()} aria-label="Gửi">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>
      {turns.length > 0 && <button type="button" className="ask-reset" onClick={() => setTurns(() => [])} disabled={busy}>Cuộc trò chuyện mới</button>}
    </section>
  </div>;
}

export function AskClub() {
  const [open, setOpen] = useState(false);
  const [turns, setTurnsState] = useState<Turn[]>([]);
  const setTurns = useCallback((update: (current: Turn[]) => Turn[]) => setTurnsState(update), []);
  const close = useCallback(() => setOpen(false), []);
  return <>
    {/* Hidden while the chat is open, so it never floats above the popup's backdrop. */}
    {!open && <button type="button" className="ask-fab" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Hỏi AI về CLB">
      <span className="app-icon app-icon-ai" aria-hidden="true" /><span className="ask-fab-label">Hỏi AI</span>
    </button>}
    <Presence show={open}>{open && <AskPanel turns={turns} setTurns={setTurns} onClose={close} />}</Presence>
  </>;
}

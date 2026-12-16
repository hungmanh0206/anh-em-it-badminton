"use client";

import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { backdropDismissProps, Presence } from "./modal";

// "Hỏi AI": a round floating button with the AI sparkle (bottom right, above the phone tab bar) opening a chat about the
// club — results, rankings, ELO, rules. Answers come from /api/ask (lib/club-ask.ts). Each member's conversations are
// kept (ask_conversations, migration 020): a list beside the chat (a view of its own on phones) to start a new one,
// switch, rename or delete. Styles: app/ask-club.css (classes start "ask-").

type Turn = { role: "user" | "assistant"; content: string; failed?: boolean; stopped?: boolean };
type ConversationItem = { id: string; title: string; updated_at: string };

const SUGGESTIONS = [
  "Tháng này ai đang dẫn đầu BXH?",
  "Mình hợp đánh cặp với ai nhất?",
  "Ai là đối thủ khó chơi nhất của mình?",
  "ELO được tính thế nào?",
];

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const PLUS = "M12 5v14M5 12h14";
const PENCIL = "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4";
const TRASH = "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3";
const LIST = "M5 7h14M5 12h14M5 17h14";
const CHECK = "M5 12.5l4.5 4.5L19 7";
const CLOSE = "M6 6l12 12M18 6L6 18";
const ENTER = "M20 5v6a4 4 0 0 1-4 4H5M9 10l-5 5 5 5";

const shortDate = (iso: string) => {
  const date = new Date(iso);
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
};

// The model writes plain text, sometimes with **bold**; show the bold, drop the stars. Links (directions to the court) open.
function AnswerText({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|https:\/\/[^\s<>()*«»]*[^\s<>()*«».,;:!?])/g).map((part, index) => (part.startsWith("**") && part.endsWith("**") ? <b key={index}>{part.slice(2, -2)}</b>
    : part.startsWith("https://") ? <a key={index} href={part} target="_blank" rel="noopener noreferrer" style={{ color: "var(--bar-accent)", fontWeight: 700, overflowWrap: "anywhere" }}>{part}</a> : part))}</>;
}

async function authHeaders() {
  const { data: { session } } = await supabase!.auth.getSession();
  return { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) };
}

// One row of the list: open it, rename it in place, or delete it (a second press confirms).
function ConversationRow({ item, active, onOpen, onRename, onDelete }: { item: ConversationItem; active: boolean; onOpen: () => void; onRename: (title: string) => Promise<boolean>; onDelete: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);
  const cancel = () => { setEditing(false); setDraft(item.title); };
  const save = async () => {
    const title = draft.trim();
    if (!title || title === item.title) { cancel(); return; }
    if (await onRename(title)) setEditing(false);
  };
  if (editing) return <li className="ask-conv is-editing">
    <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={80} autoFocus aria-label="Tên cuộc trò chuyện"
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); void save(); }
        // Escape leaves the rename only, not the whole chat.
        if (event.key === "Escape") { event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); cancel(); }
      }} />
    <button type="button" className="ask-icon-btn" onClick={() => void save()} aria-label="Lưu"><Icon d={CHECK} /></button>
    <button type="button" className="ask-icon-btn" onClick={cancel} aria-label="Hủy"><Icon d={CLOSE} /></button>
  </li>;
  return <li className={`ask-conv${active ? " is-active" : ""}`}>
    <button type="button" className="ask-conv-open" onClick={onOpen} aria-current={active ? "true" : undefined}>
      <b>{item.title}</b><small>{shortDate(item.updated_at)}</small>
    </button>
    <span className="ask-conv-actions">
      <button type="button" className="ask-icon-btn" onClick={() => { setDraft(item.title); setEditing(true); }} aria-label={`Đổi tên "${item.title}"`}><Icon d={PENCIL} /></button>
      <button type="button" className={`ask-icon-btn${confirming ? " is-danger" : ""}`} onClick={() => (confirming ? void onDelete() : setConfirming(true))} aria-label={confirming ? "Bấm lần nữa để xoá" : `Xoá "${item.title}"`}>{confirming ? <span>Xoá?</span> : <Icon d={TRASH} />}</button>
    </span>
  </li>;
}

type ChatState = { activeId: string | null; turns: Turn[]; conversations: ConversationItem[] };

function AskPanel({ state, setState, onClose }: { state: ChatState; setState: (update: (current: ChatState) => ChatState) => void; onClose: () => void }) {
  const { activeId, turns, conversations } = state;
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [view, setView] = useState<"chat" | "list">("chat");
  const [notice, setNotice] = useState("");
  const backdropRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    const backdrop = backdropRef.current;
    if (!viewport || !backdrop) return;

    // The keyboard can resize and pan the visible viewport without resizing the layout viewport.
    const followViewport = () => {
      const list = listRef.current;
      const atBottom = list && list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
      backdrop.style.setProperty("--ask-viewport-top", `${viewport.offsetTop}px`);
      backdrop.style.setProperty("--ask-viewport-height", `${viewport.height}px`);
      if (atBottom) list.scrollTop = list.scrollHeight;
    };
    followViewport();
    viewport.addEventListener("resize", followViewport);
    viewport.addEventListener("scroll", followViewport);
    return () => {
      viewport.removeEventListener("resize", followViewport);
      viewport.removeEventListener("scroll", followViewport);
    };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  // The member's conversations, newest first (missing until migration 020 is run: then there is just the one chat).
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("ask_conversations").select("id, title, updated_at").order("updated_at", { ascending: false }).then(({ data }) => {
      if (data) setState((current) => ({ ...current, conversations: data as ConversationItem[] }));
    });
  }, [setState]);
  // Newest message in sight.
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [turns, busy]);

  const open = async (id: string) => {
    setView("chat");
    setNotice("");
    if (id === activeId || !supabase) return;
    setState((current) => ({ ...current, activeId: id, turns: [] }));
    setLoadingTurns(true);
    const { data } = await supabase.from("ask_conversations").select("turns").eq("id", id).maybeSingle();
    setLoadingTurns(false);
    setState((current) => (current.activeId === id ? { ...current, turns: ((data as { turns?: Turn[] } | null)?.turns ?? []) } : current));
  };
  const startNew = () => {
    setView("chat");
    setNotice("");
    setState((current) => ({ ...current, activeId: null, turns: [] }));
    inputRef.current?.focus();
  };
  const rename = async (id: string, title: string) => {
    const response = await fetch("/api/ask", { method: "PATCH", headers: await authHeaders(), body: JSON.stringify({ conversationId: id, title }) });
    const result = await response.json().catch(() => ({})) as { title?: string; error?: string };
    if (!response.ok) { setNotice(result.error || "Chưa đổi được tên, thử lại sau nhé."); return false; }
    setState((current) => ({ ...current, conversations: current.conversations.map((item) => (item.id === id ? { ...item, title: result.title ?? title } : item)) }));
    return true;
  };
  const remove = async (id: string) => {
    const response = await fetch("/api/ask", { method: "DELETE", headers: await authHeaders(), body: JSON.stringify({ conversationId: id }) });
    if (!response.ok) { setNotice("Chưa xoá được, thử lại sau nhé."); return; }
    setState((current) => ({
      conversations: current.conversations.filter((item) => item.id !== id),
      activeId: current.activeId === id ? null : current.activeId,
      turns: current.activeId === id ? [] : current.turns,
    }));
  };

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy || !supabase) return;
    const askedIn = activeId;
    setState((current) => ({ ...current, turns: [...current.turns, { role: "user", content: text }] }));
    setDraft("");
    setBusy(true);
    setNotice("");
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch("/api/ask", { method: "POST", headers: await authHeaders(), body: JSON.stringify({ conversationId: askedIn, question: text }), signal: controller.signal });
      const result = await response.json().catch(() => ({})) as { answer?: string; error?: string; conversationId?: string | null; title?: string };
      setState((current) => {
        if (current.activeId !== askedIn) return current;
        if (!response.ok || !result.answer) return { ...current, turns: [...current.turns, { role: "assistant", content: result.error || "Chưa trả lời được, bạn thử lại sau nhé.", failed: true }] };
        const id = result.conversationId ?? null;
        const others = current.conversations.filter((item) => item.id !== id);
        const existing = current.conversations.find((item) => item.id === id);
        return {
          activeId: id,
          turns: [...current.turns, { role: "assistant", content: result.answer }],
          // The conversation moves to the top of the list (a new one appears there with its title).
          conversations: id ? [{ id, title: existing?.title ?? result.title ?? text, updated_at: new Date().toISOString() }, ...others] : current.conversations,
        };
      });
    } catch {
      const stopped = controller.signal.aborted;
      setState((current) => (current.activeId !== askedIn ? current : { ...current, turns: [...current.turns, stopped ? { role: "assistant", content: "Đã dừng trả lời.", failed: true, stopped: true } : { role: "assistant", content: "Không kết nối được máy chủ, bạn thử lại sau nhé.", failed: true }] }));
    } finally {
      if (pending.current === controller) pending.current = null;
      setBusy(false);
      inputRef.current?.focus();
    }
  };
  // The stop button: drop the answer that is on its way (the server does not keep a question whose asker left).
  const stop = () => pending.current?.abort();
  // Leaving the chat stops a question still waiting.
  useEffect(() => () => pending.current?.abort(), []);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends, Shift+Enter starts a new line (and an IME still composing a word keeps its Enter).
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(draft);
    }
  };
  const activeTitle = conversations.find((item) => item.id === activeId)?.title ?? "Cuộc trò chuyện mới";

  return <div ref={backdropRef} className="modal-backdrop ask-backdrop" role="dialog" aria-modal="true" aria-labelledby="ask-title" {...backdropDismissProps(onClose)}>
    <section className={`ask-modal is-view-${view}`}>
      <aside className="ask-side" aria-label="Các cuộc trò chuyện">
        <button type="button" className="ask-new" onClick={startNew}><Icon d={PLUS} />Cuộc trò chuyện mới</button>
        {conversations.length ? <ul className="ask-convs">
          {conversations.map((item) => <ConversationRow key={item.id} item={item} active={item.id === activeId} onOpen={() => void open(item.id)} onRename={(title) => rename(item.id, title)} onDelete={() => remove(item.id)} />)}
        </ul> : <p className="ask-side-empty">Chưa có cuộc trò chuyện nào. Hỏi câu đầu tiên là cuộc trò chuyện được lưu lại ở đây.</p>}
      </aside>

      <div className="ask-main">
        <header className="ask-header">
          <button type="button" className="ask-icon-btn ask-list-toggle" onClick={() => setView(view === "list" ? "chat" : "list")} aria-label="Các cuộc trò chuyện" aria-expanded={view === "list"}><Icon d={LIST} /></button>
          <span className="app-icon app-icon-ai" aria-hidden="true" />
          <div>
            <h2 id="ask-title">Hỏi AI về CLB</h2>
            <p>{activeTitle}</p>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">×</button>
        </header>

        <div className="ask-list" ref={listRef} aria-live="polite">
          {turns.length === 0 && !loadingTurns && <div className="ask-empty">
            <p>Kết quả, BXH, ELO, đồng đội, thể lệ… cứ hỏi tự nhiên. Gợi ý để bắt đầu:</p>
            <div className="ask-suggestions">{SUGGESTIONS.map((suggestion) => <button key={suggestion} type="button" onClick={() => void ask(suggestion)}>{suggestion}</button>)}</div>
          </div>}
          {turns.map((turn, index) => <div key={index} className={`ask-bubble is-${turn.role}${turn.stopped ? " is-stopped" : turn.failed ? " is-failed" : ""}`}>{turn.role === "assistant" ? <AnswerText text={turn.content} /> : turn.content}</div>)}
          {(busy || loadingTurns) && <div className="ask-bubble is-assistant is-typing" aria-label={busy ? "AI đang trả lời" : "Đang tải"}><i /><i /><i /></div>}
        </div>

        {notice && <p className="ask-notice">{notice}</p>}
        <form className="ask-form" onSubmit={(event) => { event.preventDefault(); void ask(draft); }}>
          <textarea ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} placeholder="Nhập câu hỏi…" rows={1} maxLength={1000} aria-label="Câu hỏi" autoFocus />
          {busy
            ? <button type="button" className="ask-send is-stop" onClick={stop} aria-label="Dừng trả lời"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="4.5" width="15" height="15" rx="3.5" fill="currentColor" /></svg></button>
            : <button type="submit" className="ask-send" disabled={!draft.trim()} aria-label="Gửi (Enter)"><Icon d={ENTER} /></button>}
        </form>
      </div>
    </section>
  </div>;
}

export function AskClub() {
  const [open, setOpen] = useState(false);
  // Kept while the app is open, so closing the chat and opening it again shows the same conversation.
  const [state, setStateValue] = useState<ChatState>({ activeId: null, turns: [], conversations: [] });
  const setState = useCallback((update: (current: ChatState) => ChatState) => setStateValue(update), []);
  const close = useCallback(() => setOpen(false), []);
  return <>
    {/* Hidden while the chat is open, so it never floats above the popup's backdrop. */}
    {!open && <button type="button" className="ask-fab" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Hỏi AI về CLB">
      <span className="app-icon app-icon-ai" aria-hidden="true" />
    </button>}
    <Presence show={open}>{open && <AskPanel state={state} setState={setState} onClose={close} />}</Presence>
  </>;
}

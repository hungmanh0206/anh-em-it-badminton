"use client";

import { type ReactNode, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { backdropDismissProps } from "./modal";
import { useCollapse } from "./reveal-text";

// Kết nối Zalo, opened from the profile card: whether this member's Zalo is connected to the club bot, the two steps to
// connect (message the bot «liên kết», enter the code it sends back) or a way to disconnect; an admin also sees whether
// the bot's webhook reaches this app and can switch it on. /api/zalo/link and /api/zalo/setup. Styles: app/zalo.css.

export type ZaloStatus = { linked: boolean; bot?: { configured: boolean; active: boolean } };

async function authed(path: string, init?: RequestInit) {
  if (!supabase) throw new Error("Chưa kết nối máy chủ.");
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown> & { error?: string };
  if (!response.ok) throw new Error(payload.error || "Không thể cập nhật kết nối Zalo.");
  return payload;
}

/** The signed-in member's Zalo status, or null while unknown (no server, not signed in, a failed request). */
export async function loadZaloStatus(): Promise<ZaloStatus | null> {
  try {
    const payload = await authed("/api/zalo/link");
    return { linked: payload.linked === true, ...(payload.bot ? { bot: payload.bot as ZaloStatus["bot"] } : {}) };
  } catch {
    return null;
  }
}

/** Zalo's mark (public/app-icons/zalo.png), here and on the profile card's Zalo row. */
export const ZaloMark = ({ className }: { className: string }) => <img className={className} src="/app-icons/zalo.png" alt="" aria-hidden="true" decoding="async" />;

/** An admin part that opens and closes smoothly: a title, a count, the arrow; closed at first to keep the window short. */
function Fold({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { mounted, ref } = useCollapse<HTMLDivElement>(open);
  return <div className="zc-sec zc-fold">
    <button type="button" className={`zc-fold-head${open ? " is-open" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      <h3>{title}</h3>{badge}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {mounted && <div ref={ref} className="zc-fold-body">{children}</div>}
  </div>;
}

export function ZaloStatusPill({ on, onLabel = "Đã kết nối", offLabel = "Chưa kết nối" }: { on: boolean; onLabel?: string; offLabel?: string }) {
  return <span className={`zc-pill${on ? " is-on" : ""}`}><i aria-hidden="true" />{on ? onLabel : offLabel}</span>;
}

export function ZaloLinkDialog({ memberName, status, onClose, onChanged }: {
  memberName: string;
  status: ZaloStatus | null;
  onClose: () => void;
  onChanged: (status: ZaloStatus) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"link" | "unlink" | "setup" | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const linked = status?.linked === true;
  const bot = status?.bot;
  const validCode = /^[0-9A-F]{12}$/.test(code);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [busy, onClose]);

  const run = async (action: "link" | "unlink" | "setup") => {
    if (busy) return;
    setBusy(action);
    setFeedback(null);
    try {
      if (action === "setup") await authed("/api/zalo/setup", { method: "POST", body: "{}" });
      else await authed("/api/zalo/link", { method: "POST", body: JSON.stringify(action === "link" ? { code } : { unlink: true }) });
      const next = await loadZaloStatus();
      if (next) onChanged(next);
      setCode("");
      setConfirmUnlink(false);
      setFeedback({ text: action === "link" ? "Đã kết nối Zalo." : action === "unlink" ? "Đã hủy kết nối Zalo." : "Bot đã sẵn sàng nhận tin nhắn.", error: false });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "Không thể cập nhật kết nối Zalo.", error: true });
    } finally {
      setBusy(null);
    }
  };

  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="zc-title" {...backdropDismissProps(() => { if (!busy) onClose(); })}>
    <section className="zc">
      <header className="zc-head">
        <ZaloMark className="zc-icon" />
        <div>
          <h2 id="zc-title">Kết nối Zalo</h2>
          <p>Dùng bot CLB trong nhóm Zalo</p>
        </div>
        <button type="button" className="zc-close" onClick={onClose} disabled={Boolean(busy)} aria-label="Đóng"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      </header>

      <div className="zc-sec">
        <div className="zc-sec-head"><h3>Tài khoản</h3>{status && <ZaloStatusPill on={linked} />}</div>
        {!status ? <p className="zc-muted">Đang kiểm tra trạng thái…</p> : linked ? <>
          {confirmUnlink ? <div className="zc-actions">
            <span className="zc-muted zc-hint">Hủy kết nối Zalo?</span>
            <button type="button" className="soft-btn" onClick={() => setConfirmUnlink(false)} disabled={Boolean(busy)}>Hủy</button>
            <button type="button" className="zc-danger" onClick={() => void run("unlink")} disabled={Boolean(busy)}>{busy === "unlink" ? "Đang hủy…" : "Đồng ý"}</button>
          </div> : <div className="zc-row">
            <p className="zc-text">Đang gắn với <b>{memberName}</b></p>
            <button type="button" className="zc-link-danger" onClick={() => setConfirmUnlink(true)}>Hủy kết nối</button>
          </div>}
        </> : <>
          <ol className="zc-steps">
            <li><span>1</span><p>Nhắn riêng bot: <b>liên kết</b></p></li>
            <li><span>2</span><p>Nhập mã bot gửi lại</p></li>
          </ol>
          <form className="zc-code" onSubmit={(event) => { event.preventDefault(); if (validCode) void run("link"); }}>
            <input className="mq-in zc-code-input" value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 12))}
              placeholder="Mã 12 ký tự" aria-label="Mã kết nối" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={Boolean(busy)} />
            <button type="submit" className="primary" disabled={!validCode || Boolean(busy)}>{busy === "link" ? "Đang kết nối…" : "Kết nối"}</button>
          </form>
        </>}
      </div>

      {bot && <div className="zc-sec">
        <div className="zc-sec-head"><h3>Bot CLB</h3><ZaloStatusPill on={bot.active} onLabel="Đang hoạt động" offLabel={bot.configured ? "Chưa kích hoạt" : "Chưa cấu hình"} /></div>
        {!bot.configured ? <p className="zc-text">Thiếu ZALO_BOT_TOKEN, ZALO_WEBHOOK_SECRET trên Vercel.</p> : <div className="zc-actions">
          {bot.active && <span className="zc-muted zc-hint">Bot không trả lời thì kích hoạt lại.</span>}
          <button type="button" className="soft-btn" onClick={() => void run("setup")} disabled={Boolean(busy)}>{busy === "setup" ? "Đang kích hoạt…" : bot.active ? "Kích hoạt lại" : "Kích hoạt"}</button>
        </div>}
      </div>}

      {bot && <LessonsSection />}

      {bot && <UnansweredSection />}

      {feedback && <p className={`zc-feedback${feedback.error ? " is-error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </section>
  </div>;
}

type Lesson = { id: number; lesson: string; source: "taught" | "correction"; author: string | null; context: string | null; approved: boolean; created_at: string };

// Admins: what the bot has learnt. Lessons the admin teaches (here or «nhớ là …» in Zalo) apply at once; the others
// (members' «nhớ là …», lessons the bot drew from a correction) wait here for «Duyệt».
function LessonsSection() {
  const [items, setItems] = useState<Lesson[] | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  const load = () => authed("/api/zalo/lessons").then((payload) => {
    setItems(Array.isArray(payload.items) ? payload.items as Lesson[] : []);
    setReady(payload.ready !== false);
  });
  useEffect(() => {
    let live = true;
    authed("/api/zalo/lessons").then((payload) => {
      if (!live) return;
      setItems(Array.isArray(payload.items) ? payload.items as Lesson[] : []);
      setReady(payload.ready !== false);
    }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, []);

  const act = async (method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await authed("/api/zalo/lessons", { method, body: JSON.stringify(body) });
      if (method === "POST") setDraft("");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Chưa lưu được, thử lại nhé.");
    } finally {
      setBusy(false);
    }
  };

  const waiting = items?.filter((item) => !item.approved).length ?? 0;
  const lesson = draft.trim();

  return <Fold title="Bot đã học" badge={waiting > 0 ? <span className="zc-q-tag">{waiting} chờ duyệt</span> : items?.length ? <span className="zc-count">{items.length}</span> : null}>
    {!items ? <p className="zc-muted">Đang tải…</p> : !ready ? <p className="zc-text">Chạy migration 027 trong Supabase để bật mục này.</p> : <>
      <p className="zc-text">Trong nhóm: nhắc bot, nói <b>nhớ là …</b></p>
      <form className="zc-code" onSubmit={(event) => { event.preventDefault(); if (lesson.length >= 3) void act("POST", { lesson }); }}>
        <input className="mq-in zc-lesson-input" value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 300))}
          placeholder="Ví dụ: «anh zai» là Hùng" aria-label="Bài học mới" disabled={busy} />
        <button type="submit" className="primary" disabled={lesson.length < 3 || busy}>Lưu</button>
      </form>
      {error && <p className="zc-lesson-error" role="alert">{error}</p>}
      {items.length > 0 && <ul className="zc-qs">
        {items.map((item) => <li key={item.id} className={item.approved ? undefined : "is-waiting"}>
          <div>
            <p className="zc-q">{item.lesson}</p>
            {item.context && <p className="zc-q-ctx">{item.context}</p>}
            <p className="zc-q-meta">
              <span className={`zc-q-tag${item.approved ? " is-approved" : ""}`}>{item.approved ? "Đang dùng" : "Chờ duyệt"}</span>
              {item.source === "correction" ? "Bot tự rút" : item.author ? `${item.author} dạy` : "Được dạy"} · {when(item.created_at)}
            </p>
          </div>
          <div className="zc-q-actions">
            {!item.approved && <button type="button" className="zc-q-approve" onClick={() => void act("PATCH", { id: item.id })} disabled={busy}>Duyệt</button>}
            <button type="button" className="zc-q-remove" onClick={() => void act("DELETE", { id: item.id })} disabled={busy} aria-label="Xóa bài học này"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg></button>
          </div>
        </li>)}
      </ul>}
    </>}
  </Fold>;
}

type Unanswered = { id: number; question: string; reason: "not_understood" | "no_data" | "reported_wrong"; answer: string | null; created_at: string };
const when = (iso: string) => {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} · ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const REASONS: Record<Unanswered["reason"], string> = { not_understood: "Không hiểu", no_data: "Thiếu dữ liệu", reported_wrong: "Bị báo sai" };

// Admins: the latest questions the bot could not answer, or that a member told it were wrong (who asked is not kept).
function UnansweredSection() {
  const [items, setItems] = useState<Unanswered[] | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    authed("/api/zalo/unanswered").then((payload) => {
      if (!live) return;
      setItems(Array.isArray(payload.items) ? payload.items as Unanswered[] : []);
      setReady(payload.ready !== false);
    }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, []);

  const remove = async (id?: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await authed("/api/zalo/unanswered", { method: "DELETE", body: JSON.stringify(id === undefined ? {} : { id }) });
      setItems((current) => (id === undefined ? [] : (current ?? []).filter((item) => item.id !== id)));
    } catch {
      // Left as it was; the admin can try again.
    } finally {
      setBusy(false);
    }
  };

  return <Fold title="Câu bot trả lời chưa tốt" badge={items?.length ? <span className="zc-count">{items.length}</span> : null}>
    {!items ? <p className="zc-muted">Đang tải…</p> : !ready ? <p className="zc-text">Chạy migration 025 trong Supabase để bật mục này.</p> : !items.length ? <p className="zc-text">Chưa có câu nào.</p> : <><div className="zc-actions"><button type="button" className="zc-link-danger" onClick={() => void remove()} disabled={busy}>Xóa hết</button></div><ul className="zc-qs">
      {items.map((item) => <li key={item.id}>
        <div>
          <p className="zc-q">{item.question}</p>
          <p className="zc-q-meta"><span className={`zc-q-tag is-${item.reason}`}>{REASONS[item.reason]}</span>{when(item.created_at)}</p>
        </div>
        <button type="button" className="zc-q-remove" onClick={() => void remove(item.id)} disabled={busy} aria-label="Xóa câu này"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg></button>
      </li>)}
    </ul></>}
  </Fold>;
}

"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { backdropDismissProps } from "./modal";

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

const ChatIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.6-4.4A7.5 7.5 0 1 1 20 11.5Z" /><path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" strokeWidth="2.6" /></svg>;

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
        <span className="zc-icon"><ChatIcon /></span>
        <div>
          <h2 id="zc-title">Kết nối Zalo</h2>
          <p>Điểm danh, chọn số và tra cứu ngay trong nhóm Zalo của CLB.</p>
        </div>
        <button type="button" className="zc-close" onClick={onClose} disabled={Boolean(busy)} aria-label="Đóng"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      </header>

      <div className="zc-sec">
        <div className="zc-sec-head"><h3>Tài khoản của bạn</h3>{status && <ZaloStatusPill on={linked} />}</div>
        {!status ? <p className="zc-muted">Đang kiểm tra trạng thái…</p> : linked ? <>
          <p className="zc-text">Zalo của bạn đang gắn với tài khoản <b>{memberName}</b>. Trong nhóm, nhắc tên bot rồi gõ <b>tham gia</b>, <b>chọn số</b>, <b>BXH</b>…</p>
          <div className="zc-actions">
            {confirmUnlink ? <>
              <span className="zc-muted">Hủy kết nối Zalo với tài khoản này?</span>
              <button type="button" className="soft-btn" onClick={() => setConfirmUnlink(false)} disabled={Boolean(busy)}>Hủy</button>
              <button type="button" className="zc-danger" onClick={() => void run("unlink")} disabled={Boolean(busy)}>{busy === "unlink" ? "Đang hủy…" : "Đồng ý"}</button>
            </> : <button type="button" className="zc-link-danger" onClick={() => setConfirmUnlink(true)}>Hủy kết nối</button>}
          </div>
        </> : <>
          <ol className="zc-steps">
            <li><span>1</span><p>Nhắn riêng cho bot của CLB chữ <b>liên kết</b>.</p></li>
            <li><span>2</span><p>Nhập mã 12 ký tự bot gửi lại (dùng được trong 10 phút).</p></li>
          </ol>
          <form className="zc-code" onSubmit={(event) => { event.preventDefault(); if (validCode) void run("link"); }}>
            <input className="mq-in zc-code-input" value={code} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 12))}
              placeholder="Mã 12 ký tự" aria-label="Mã kết nối" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={Boolean(busy)} />
            <button type="submit" className="primary" disabled={!validCode || Boolean(busy)}>{busy === "link" ? "Đang kết nối…" : "Kết nối"}</button>
          </form>
        </>}
      </div>

      {bot && <div className="zc-sec">
        <div className="zc-sec-head"><h3>Bot của CLB</h3><ZaloStatusPill on={bot.active} onLabel="Đang hoạt động" offLabel={bot.configured ? "Chưa kích hoạt" : "Chưa cấu hình"} /></div>
        <p className="zc-text">{bot.active ? <>Bot đang nhận tin nhắn từ Zalo. Admin và Sub-admin nhập tỉ số bằng cách nhắc bot rồi gõ <b>trận 3 21-15</b>, sau đó trả lời <b>đúng</b>. Kích hoạt lại nếu bot không phản hồi.</> : bot.configured ? "Kích hoạt để bot bắt đầu nhận tin nhắn từ Zalo." : "Cần thêm ZALO_BOT_TOKEN và ZALO_WEBHOOK_SECRET trên Vercel."}</p>
        {bot.configured && <div className="zc-actions">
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

  return <div className="zc-sec">
    <div className="zc-sec-head"><h3>Bot đã học</h3>{waiting > 0 && <span className="zc-q-tag">{waiting} chờ duyệt</span>}</div>
    {!items ? <p className="zc-muted">Đang tải…</p> : !ready ? <p className="zc-text">Chạy migration 027 trong Supabase để bật mục này.</p> : <>
      <p className="zc-text">Dạy bot bằng cách nhắc bot rồi nói <b>nhớ là …</b>, hoặc gõ ở dưới. Bài học của Admin dùng ngay; của thành viên và bài bot tự rút khi bị sửa thì chờ bạn duyệt.</p>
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
  </div>;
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

  return <div className="zc-sec">
    <div className="zc-sec-head"><h3>Câu bot chưa trả lời tốt</h3>{items && items.length > 0 && <button type="button" className="zc-link-danger" onClick={() => void remove()} disabled={busy}>Xóa hết</button>}</div>
    {!items ? <p className="zc-muted">Đang tải…</p> : !ready ? <p className="zc-text">Chạy migration 025 trong Supabase để bật mục này.</p> : !items.length ? <p className="zc-text">Chưa có câu nào. Khi bot không hiểu, thiếu dữ liệu hoặc bị báo «sai rồi», câu hỏi sẽ hiện ở đây (không lưu ai hỏi, giữ 30 ngày).</p> : <ul className="zc-qs">
      {items.map((item) => <li key={item.id}>
        <div>
          <p className="zc-q">{item.question}</p>
          <p className="zc-q-meta"><span className={`zc-q-tag is-${item.reason}`}>{REASONS[item.reason]}</span>{when(item.created_at)}</p>
        </div>
        <button type="button" className="zc-q-remove" onClick={() => void remove(item.id)} disabled={busy} aria-label="Xóa câu này"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg></button>
      </li>)}
    </ul>}
  </div>;
}

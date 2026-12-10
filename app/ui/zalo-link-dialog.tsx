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
        <p className="zc-text">{bot.active ? "Bot đang nhận tin nhắn từ Zalo. Kích hoạt lại nếu bot không phản hồi." : bot.configured ? "Kích hoạt để bot bắt đầu nhận tin nhắn từ Zalo." : "Cần thêm ZALO_BOT_TOKEN và ZALO_WEBHOOK_SECRET trên Vercel."}</p>
        {bot.configured && <div className="zc-actions">
          <button type="button" className="soft-btn" onClick={() => void run("setup")} disabled={Boolean(busy)}>{busy === "setup" ? "Đang kích hoạt…" : bot.active ? "Kích hoạt lại" : "Kích hoạt"}</button>
        </div>}
      </div>}

      {feedback && <p className={`zc-feedback${feedback.error ? " is-error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    </section>
  </div>;
}

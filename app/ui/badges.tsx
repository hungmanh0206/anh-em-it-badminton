"use client";

import { onAppResume, reloadOnRejoin } from "@/app/ui/live";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

// Xếp hạng › Bảng vàng › Danh hiệu cá nhân: each badge with its icon, rule, holders and an AI line; everyone else's
// progress behind a toggle. Live: a saved score, a check-in or a closed month recomputes it on every open screen.
// /api/badges. Styles: app/badges.css (classes start "badge-").

type Holder = { name: string; username: string; detail: string; since?: string | null };
type Badge = { id: string; name: string; rule: string; holders: Holder[]; others: Holder[]; note: string | null };

let badgeChannelSeq = 0;

async function authHeader() {
  const { data: { session } } = await supabase!.auth.getSession();
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : null;
}

export function BadgeBoard({ avatarOf }: { avatarOf: (username: string) => ReactNode }) {
  const [badges, setBadges] = useState<Badge[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);
  const timer = useRef<number | null>(null);

  // The badges, then the AI lines brought up to date (only for badges whose holders changed).
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      const headers = await authHeader();
      if (!headers) return;
      const ask = async (notes: boolean) => {
        const response = await fetch(`/api/badges${notes ? "?notes=1" : ""}`, { headers }).catch(() => null);
        return await response?.json().catch(() => null) as { badges?: Badge[] } | null;
      };
      const first = await ask(false);
      if (cancelled || !first?.badges) return;
      setBadges(first.badges);
      const withNotes = await ask(true);
      if (!cancelled && withNotes?.badges) setBadges(withNotes.badges);
    })();
    return () => { cancelled = true; };
  }, [tick]);

  // Live: results, attendance and monthly levels move the badges; an AI line written anywhere shows at once.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const refresh = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setTick((value) => value + 1), 800);
    };
    const channel = client
      .channel(`badges-live-${++badgeChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "attendances" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "monthly_results" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes" }, (change) => {
        const row = change.new as { key?: string; content?: string };
        if (!row?.key?.startsWith("badges:")) return;
        const id = row.key.slice("badges:".length);
        setBadges((current) => current?.map((badge) => (badge.id === id ? { ...badge, note: row.content || null } : badge)) ?? current);
      })
      .subscribe(reloadOnRejoin(refresh));
    const stopResume = onAppResume(refresh);
    return () => { stopResume(); if (timer.current) window.clearTimeout(timer.current); void client.removeChannel(channel); };
  }, []);

  if (!badges) return <section className="panel badge-loading" aria-busy="true">Đang tải danh hiệu…</section>;
  return <div className="badge-grid">
    {badges.map((badge) => <article key={badge.id} className={`panel badge-card${badge.holders.length ? "" : " is-empty"}`}>
      <div className="badge-head">
        <span className={`badge-icon badge-icon-${badge.id}`} aria-hidden="true" />
        <div>
          <h3>{badge.name}</h3>
          <p>{badge.rule}</p>
        </div>
        <span className="badge-count">{badge.holders.length}</span>
      </div>
      {badge.holders.length ? <ul className="badge-people">
        {badge.holders.map((holder) => <li key={holder.username}>{avatarOf(holder.username)}<span><b>{holder.name}</b><small>{holder.detail}{holder.since ? ` · từ ${holder.since}` : ""}</small></span></li>)}
      </ul> : <p className="badge-none">Chưa ai đạt danh hiệu này. Ai sẽ là người đầu tiên?</p>}
      {badge.note && <p className="badge-note"><span className="app-icon app-icon-ai" aria-hidden="true" /><span>{badge.note}</span></p>}
      {badge.others.length > 0 && <>
        <button type="button" className="badge-toggle" aria-expanded={Boolean(open[badge.id])} onClick={() => setOpen((current) => ({ ...current, [badge.id]: !current[badge.id] }))}>
          {open[badge.id] ? "Ẩn tiến độ" : `Tiến độ ${badge.others.length} người còn lại`}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {open[badge.id] && <ul className="badge-people is-others">{badge.others.map((other) => <li key={other.username}>{avatarOf(other.username)}<span><b>{other.name}</b><small>{other.detail}</small></span></li>)}</ul>}
      </>}
    </article>)}
  </div>;
}

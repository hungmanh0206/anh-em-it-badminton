"use client";

import { type ReactNode, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AiReview, SESSION_REVIEW_LABELS } from "./ai-review";

// "Tuần này" on Home: the latest played session at a glance (the upset, the thriller, the most wins, the biggest ELO
// rise, each with its people's avatars and names) and its AI review. /api/week-highlights. Styles: app/week-card.css (classes start "week-").

type Person = { username: string; name: string };
type Highlight = { no: number; people: Person[]; winners: string; losers: string; score: string; margin: number; deuce: boolean; winnerChance: number | null };
type Week = {
  sessionId: string | null; date: string; matchCount: number; playerCount: number;
  upset: Highlight | null; thriller: Highlight | null;
  topWinners: { people: Person[]; wins: number; of: number } | null;
  riser: { people: Person[]; delta: number } | null;
  review: string;
};

const dayLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
let weekChannelSeq = 0;

/** `refreshKey` changes when the session's results do, so the card follows a newly finished session. */
export function WeekCard({ refreshKey, avatarOf }: { refreshKey: string; avatarOf: (username: string) => ReactNode }) {
  const [week, setWeek] = useState<Week | null>(null);
  const [review, setReview] = useState("");
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) return;
      const response = await fetch("/api/week-highlights", { headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => null);
      const result = await response?.json().catch(() => null) as { week?: Week | null } | null;
      if (cancelled || !result) return;
      setWeek(result.week ?? null);
      setReview(result.week?.review ?? "");
    })();
    return () => { cancelled = true; };
  }, [refreshKey]);

  // The review is written after the session's last score is saved; show it (or a rewrite) as soon as it lands.
  const reviewSessionId = week?.sessionId ?? null;
  useEffect(() => {
    if (!supabase || !reviewSessionId) return;
    const client = supabase;
    const channel = client
      .channel(`week-review-live-${++weekChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "session_recaps", filter: `session_id=eq.${reviewSessionId}` }, (change) => {
        setReview(change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? ""));
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [reviewSessionId]);

  if (!week) return null;
  // Each tile names its people (avatar and name) and says why in a line under them.
  const tiles = [
    week.upset && { label: "Ngược kèo nhất", people: week.upset.people, note: `Trận ${week.upset.no} · thắng ${week.upset.score} · trước trận chỉ ${week.upset.winnerChance}%` },
    week.thriller && { label: "Trận nghẹt thở nhất", people: week.thriller.people, note: `Trận ${week.thriller.no} · thắng ${week.thriller.score} trước ${week.thriller.losers}${week.thriller.deuce ? " · vào deuce" : ""}` },
    week.topWinners && { label: "Thắng nhiều nhất", people: week.topWinners.people, note: `${week.topWinners.wins}/${week.topWinners.of} trận thắng` },
    week.riser && { label: "Lên ELO mạnh nhất", people: week.riser.people, note: `+${week.riser.delta} ELO sau buổi này` },
  ].filter(Boolean) as { label: string; people: Person[]; note: string }[];

  return <section className="panel week-panel">
    <div className="panel-head"><div>
      <h2>Tuần này</h2>
      <p>Thứ Bảy {dayLabel(week.date)} · {week.matchCount} trận · {week.playerCount} người</p>
    </div></div>
    <div className="week-body">
      {tiles.length > 0 && <div className="week-tiles">{tiles.map((tile) => <article key={tile.label} className="week-tile">
        <small>{tile.label}</small>
        <ul className="week-people">{tile.people.map((person) => <li key={person.username}>{avatarOf(person.username)}<b>{person.name}</b></li>)}</ul>
        <em>{tile.note}</em>
      </article>)}</div>}
      {week.sessionId && <AiReview className="week-review" text={review} endpoint="/api/session-recap" payload={{ sessionId: week.sessionId }} labels={SESSION_REVIEW_LABELS} onChange={setReview} />}
    </div>
  </section>;
}

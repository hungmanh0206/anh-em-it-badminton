"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AiReview, SESSION_REVIEW_LABELS } from "./ai-review";

// "Tuần này" on Home: the latest played session at a glance (the upset, the thriller, the most wins, the biggest ELO
// rise) and its AI review. /api/week-highlights. Styles: app/week-card.css (classes start "week-").

type Highlight = { no: number; winners: string; losers: string; score: string; margin: number; deuce: boolean; winnerChance: number | null };
type Week = {
  sessionId: string | null; date: string; matchCount: number; playerCount: number;
  upset: Highlight | null; thriller: Highlight | null;
  topWinners: { names: string[]; wins: number; of: number } | null;
  riser: { name: string; delta: number } | null;
  review: string;
};

const dayLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

/** `refreshKey` changes when the session's results do, so the card follows a newly finished session. */
export function WeekCard({ refreshKey }: { refreshKey: string }) {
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

  if (!week) return null;
  const tiles = [
    week.upset && { icon: "star", label: "Ngược kèo nhất", value: week.upset.winners, note: `Trận ${week.upset.no} · ${week.upset.score} · trước trận chỉ ${week.upset.winnerChance}%` },
    week.thriller && { icon: "target", label: "Trận nghẹt thở nhất", value: `${week.thriller.winners} thắng ${week.thriller.score}`, note: `Trận ${week.thriller.no} · trước ${week.thriller.losers}${week.thriller.deuce ? " · vào deuce" : ""}` },
    week.topWinners && { icon: "trophy", label: "Thắng nhiều nhất", value: week.topWinners.names.join(", "), note: `${week.topWinners.wins}/${week.topWinners.of} trận thắng` },
    week.riser && { icon: "ranking", label: "Lên ELO mạnh nhất", value: week.riser.name, note: `+${week.riser.delta} ELO sau buổi này` },
  ].filter(Boolean) as { icon: string; label: string; value: string; note: string }[];

  return <section className="panel week-panel">
    <div className="panel-head"><div>
      <h2>Tuần này</h2>
      <p>Thứ Bảy {dayLabel(week.date)} · {week.matchCount} trận · {week.playerCount} người</p>
    </div></div>
    <div className="week-body">
      {tiles.length > 0 && <div className="week-tiles">{tiles.map((tile) => <article key={tile.label} className="week-tile">
        <span className={`app-icon app-icon-${tile.icon} week-tile-icon`} aria-hidden="true" />
        <small>{tile.label}</small>
        <b>{tile.value}</b>
        <em>{tile.note}</em>
      </article>)}</div>}
      {week.sessionId && <AiReview className="week-review" text={review} endpoint="/api/session-recap" payload={{ sessionId: week.sessionId }} labels={SESSION_REVIEW_LABELS} onChange={setReview} />}
    </div>
  </section>;
}

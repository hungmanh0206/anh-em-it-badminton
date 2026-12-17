"use client";

import { type ReactNode, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useNews } from "./news-store";

// Trang chủ › Điểm tin, around the title race: the latest session in numbers, then (after `children`, the title race)
// the Level 1 race, badges that changed hands, and milestones within reach. Data: app/ui/news-store.ts (/api/news), kept live.
// Styles: app/club-news.css (classes start "news-").

type Person = { username: string; name: string };
type News = {
  today: string;
  level: { size: number; sessionsLeft: number; rows: { username: string; name: string; rank: number; elo: number; inside: boolean; gap: number; wins: number; move: "up" | "down" | null }[] } | null;
  milestones: { kind: string; people: Person[]; left: number; text: string }[];
  badges: { date: string | null; changes: { id: string; name: string; gained: (Person & { detail: string })[]; lost: Person[] }[]; note: string };
  numbers: {
    date: string; matches: number; players: number; points: number; average: number; deuces: number;
    widest: { no: number; score: string; winners: string }; longest: { no: number; points: number; score: string };
    topScorers: { people: Person[]; points: number } | null;
  } | null;
};

const dayLabel = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
const names = (people: Person[]) => people.map((p) => p.name).join(", ");
let newsChannelSeq = 0;

/** Reads its data from the Điểm tin store (app/ui/news-store.ts), which the page keeps fresh. */
export function ClubNews({ avatarOf, children }: { avatarOf: (username: string) => ReactNode; children?: ReactNode }) {
  const base = (useNews()?.news ?? null) as News | null;
  // The AI line on the badge changes as it arrived live, for this session; otherwise the one in the data.
  const [liveNote, setLiveNote] = useState<{ date: string; text: string } | null>(null);
  const news = base && liveNote && liveNote.date === base.badges.date ? { ...base, badges: { ...base.badges, note: liveNote.text } } : base;

  // The AI line on the badge changes arrives after the first reply; show it as soon as it is written.
  const noteKey = news?.badges.date ? `news-badges:${news.badges.date}` : null;
  useEffect(() => {
    if (!supabase || !noteKey) return;
    const client = supabase;
    const channel = client
      .channel(`club-news-note-${++newsChannelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes", filter: `key=eq.${noteKey}` }, (change) => {
        const text = change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? "");
        setLiveNote({ date: noteKey.slice("news-badges:".length), text });
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [noteKey]);

  const avatars = (people: Person[]) => <span className="news-avatars">{people.slice(0, 4).map((p) => <span key={p.username}>{avatarOf(p.username)}</span>)}</span>;

  return <>
    {news?.numbers && <NumbersCard numbers={news.numbers} avatars={avatars} />}
    {children}
    {news?.level && <section className="panel news-panel">
      <div className="panel-head"><div>
        <h2>Cuộc đua Level 1</h2>
        <p>Top {news.level.size} ELO khi chốt tháng sẽ lên Level 1{news.level.sessionsLeft > 0 ? ` · còn ${news.level.sessionsLeft} buổi` : " · tháng không còn buổi nào"}.</p>
      </div></div>
      <ol className="news-body news-level">
        {news.level.rows.map((row, index) => <li key={row.username} className={row.inside ? "is-in" : "is-out"}>
          {index > 0 && news.level!.rows[index - 1].inside && !row.inside && <span className="news-line" aria-hidden="true"><i />Vạch Level 1<i /></span>}
          <div className="news-level-row">
            <b className="news-rank">{row.rank}</b>
            {avatarOf(row.username)}
            <div className="news-level-who"><strong>{row.name}</strong><small>{row.elo} ELO</small></div>
            <div className="news-level-gap">
              <em>{row.inside ? `Hơn hạng ${news.level!.size + 1}: ${row.gap}` : `Kém hạng ${news.level!.size}: ${row.gap}`}<span className="news-unit"> ELO</span></em>
              <small className="news-wide">{row.inside ? (row.gap <= 16 ? "Mất 1 trận là có thể rơi khỏi top" : `Khoảng ${row.wins} trận thua mới rơi khỏi top`) : `Cần khoảng ${row.wins} trận thắng để vượt lên`}</small>
              <small className="news-narrow">{row.inside ? (row.gap <= 16 ? "Thua 1 trận là dễ rơi" : `Thua ~${row.wins} trận mới rơi`) : `Cần ~${row.wins} trận thắng`}</small>
            </div>
            {row.move && <span className={`news-move lv-chip lv-${row.move === "up" ? 1 : 2}`}><span className="news-wide">{row.move === "up" ? "Lên Level 1" : "Xuống Level 2"}</span><span className="news-narrow">{row.move === "up" ? "↑ Level 1" : "↓ Level 2"}</span></span>}
          </div>
        </li>)}
      </ol>
    </section>}
    {news && news.badges.changes.length > 0 && <section className="panel news-panel">
      <div className="panel-head"><div>
        <h2>Danh hiệu đổi chủ</h2>
        <p>Sau buổi {news.badges.date ? dayLabel(news.badges.date) : ""}.</p>
      </div></div>
      <div className="news-body news-list">
        {news.badges.changes.map((change) => <article key={change.id} className="news-item news-badge">
          <span className={`badge-icon badge-icon-${change.id}`} aria-hidden="true" />
          <div>
            <small>{change.name}</small>
            <p className="news-who">{change.gained.length ? <>{avatars(change.gained)}<b>{names(change.gained)}</b></> : <b>Chưa có ai giữ</b>}
              {change.lost.length > 0 && <span className="news-from">{change.gained.length ? "giành từ" : "rời khỏi"} {names(change.lost)}</span>}</p>
            {change.gained[0] && <em>{change.gained[0].detail}</em>}
          </div>
        </article>)}
        {news.badges.note && <p className="news-note"><span className="app-icon app-icon-ai" aria-hidden="true" />{news.badges.note}</p>}
      </div>
    </section>}
    {news && news.milestones.length > 0 && <Milestones milestones={news.milestones} avatars={avatars} />}
  </>;
}

// The club's own milestones (no one person) read as the section's line under its title, not as a card of their own; the
// list below holds the members' milestones.
function Milestones({ milestones, avatars }: { milestones: News["milestones"]; avatars: (people: Person[]) => ReactNode }) {
  const club = milestones.filter((item) => !item.people.length);
  const members = milestones.filter((item) => item.people.length);
  return <section className="panel news-panel">
    <div className="panel-head"><div>
      <h2>Cột mốc sắp tới</h2>
      {club.length ? club.map((item, index) => <p key={index}>{item.text}</p>)
        : <p>Kỷ lục và các mốc chỉ còn một chút nữa là chạm tới.</p>}
    </div></div>
    {members.length > 0 && <ul className="news-body news-list">
      {members.map((item, index) => <li key={`${item.kind}-${index}`} className={`news-item news-milestone news-milestone-${item.kind}`}>
        {avatars(item.people)}
        <div><b>{names(item.people)}</b><p>{item.text}</p></div>
        {item.kind === "record" && <span className="news-tag">Kỷ lục</span>}
      </li>)}
    </ul>}
  </section>;
}

function NumbersCard({ numbers, avatars }: { numbers: NonNullable<News["numbers"]>; avatars: (people: Person[]) => ReactNode }) {
  const tiles = [
    { label: "Tổng điểm", value: numbers.points.toLocaleString("vi-VN"), note: `${numbers.matches} trận · ${numbers.players} người` },
    { label: "Trung bình", value: numbers.average.toLocaleString("vi-VN"), note: "điểm mỗi trận" },
    { label: "Trận vào deuce", value: String(numbers.deuces), note: numbers.deuces ? "căng như dây đàn" : "không trận nào" },
    { label: "Cách biệt lớn nhất", value: numbers.widest.score, note: `Trận ${numbers.widest.no} · ${numbers.widest.winners}` },
    { label: "Trận nhiều điểm nhất", value: numbers.longest.score, note: `Trận ${numbers.longest.no} · ${numbers.longest.points} điểm` },
  ];
  return <section className="panel news-panel">
    <div className="panel-head"><div>
      <h2>Con số của tuần</h2>
      <p>Buổi thứ Bảy {dayLabel(numbers.date)} qua các con số.</p>
    </div></div>
    <div className="news-body news-numbers">
      {tiles.map((tile) => <article key={tile.label} className="news-number"><small>{tile.label}</small><b>{tile.value}</b><em>{tile.note}</em></article>)}
      {numbers.topScorers && <article className="news-number news-number-top">
        <small>Ghi nhiều điểm nhất</small>
        <p className="news-who">{avatars(numbers.topScorers.people)}<b>{names(numbers.topScorers.people)}</b></p>
        <em>{numbers.topScorers.points} điểm cho đội mình</em>
      </article>}
    </div>
  </section>;
}

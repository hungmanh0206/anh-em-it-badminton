// "Tuần này" on Home: the highlights of the latest played session, worked out from the stats payload (the matches, with
// each team's ELO chance before the match, and everyone's ELO after each session), plus that session's AI review.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadStatsPayload } from "@/lib/stats-server";

type StatMatch = { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number; expA: number | null };

export async function weekHighlights(admin: SupabaseClient) {
  const data = await loadStatsPayload(admin);
  const sessions = data.sessions as { date: string; present: string[] }[];
  const last = sessions.at(-1);
  if (!last) return null;
  const matches = (data.matches as StatMatch[]).filter((m) => m.date === last.date).sort((x, y) => x.no - y.no);
  if (!matches.length) return null;
  const name = (id: string) => data.members.find((m) => m.id === id)?.name ?? "?";
  // The people a tile is about, for their avatars and names.
  const people = (ids: string[]) => ids.map((id) => ({ username: data.members.find((m) => m.id === id)?.username ?? id, name: name(id) }));
  const team = (ids: string[]) => ids.map(name).join(" + ");
  const view = (m: StatMatch) => {
    const aWon = m.sa > m.sb;
    const winnerChance = typeof m.expA === "number" ? Math.round((aWon ? m.expA : 1 - m.expA) * 100) : null;
    return { no: m.no, people: people(aWon ? m.a : m.b), winners: team(aWon ? m.a : m.b), losers: team(aWon ? m.b : m.a), score: `${Math.max(m.sa, m.sb)}-${Math.min(m.sa, m.sb)}`, margin: Math.abs(m.sa - m.sb), deuce: Math.max(m.sa, m.sb) > 21, winnerChance };
  };
  const views = matches.map(view);

  // The upset: the win ELO gave the smallest chance to, if under 50%.
  const upset = views.filter((v) => v.winnerChance !== null && v.winnerChance < 50).sort((x, y) => x.winnerChance! - y.winnerChance!)[0] ?? null;
  // The thriller: the closest match, a deuce first.
  const thriller = [...views].sort((x, y) => x.margin - y.margin || Number(y.deuce) - Number(x.deuce))[0] ?? null;
  // Most wins in the session (all who share the best count).
  const wins = new Map<string, number>();
  matches.forEach((m) => (m.sa > m.sb ? m.a : m.b).forEach((id) => wins.set(id, (wins.get(id) ?? 0) + 1)));
  const best = Math.max(0, ...wins.values());
  const topWinners = best ? [...wins.entries()].filter(([, n]) => n === best).map(([id]) => id) : [];
  // The biggest ELO rise over the session: the rating after it against the one after the session before.
  const elo = data.eloBySession as { date: string; r: Record<string, number> }[];
  const after = elo.find((e) => e.date === last.date)?.r ?? {};
  const before = elo[elo.findIndex((e) => e.date === last.date) - 1]?.r ?? {};
  const rises = last.present.map((id) => ({ id, delta: (after[id] ?? 0) - (before[id] ?? after[id] ?? 0) })).filter((r) => Number.isFinite(r.delta));
  const riser = rises.sort((x, y) => y.delta - x.delta)[0];

  const { data: session } = await admin.from("play_sessions").select("id").eq("session_date", last.date).maybeSingle();
  const { data: review } = session ? await admin.from("session_recaps").select("content").eq("session_id", (session as { id: string }).id).maybeSingle() : { data: null };
  return {
    sessionId: (session as { id: string } | null)?.id ?? null,
    date: last.date,
    matchCount: matches.length,
    playerCount: last.present.length,
    upset,
    thriller,
    topWinners: topWinners.length ? { people: people(topWinners), wins: best, of: 4 } : null,
    riser: riser && riser.delta > 0 ? { people: people([riser.id]), delta: Math.round(riser.delta) } : null,
    review: (review as { content: string } | null)?.content ?? "",
  };
}

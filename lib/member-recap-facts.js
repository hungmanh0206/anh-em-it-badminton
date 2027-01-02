// The facts of one member's form, worked out in code (with the Thống kê functions, lib/stats.js) so the AI comment
// only has to write them up. Pure: it takes the stats payload (lib/stats-server.ts loadStatsPayload).
import { formProfile } from "./form-profile.js";
import { analyze, attendance, eloChange, MIN_MATCHES, pointDiff, winRate } from "./stats.js";

const pct = (x) => Math.round(winRate(x) * 100);
const RECENT = 10;

/**
 * @param {{ members: { id: string, name: string, level: number, active: boolean, joinedOn: string|null, elo: number }[],
 *   matches: { id: string, date: string, no: number, a: string[], b: string[], sa: number, sb: number, expA: number|null }[],
 *   sessions: { date: string, present: string[] }[], eloBySession: { date: string, r: Record<string, number> }[] }} data
 * @param {string} memberId
 */
export function buildMemberRecapFacts(data, memberId) {
  const member = data.members.find((m) => m.id === memberId);
  if (!member) return null;
  const nameOf = (id) => data.members.find((m) => m.id === id)?.name ?? "?";
  const mine = data.matches.filter((m) => m.a.includes(memberId) || m.b.includes(memberId));
  const st = analyze(data.matches);
  const me = st.person[memberId];
  if (!me) return { name: member.name, level: member.level, matches: 0 };

  const ranked = data.members.filter((m) => m.active).sort((x, y) => y.elo - x.elo);
  const peak = Math.max(member.elo, ...data.eloBySession.map((e) => e.r?.[memberId]).filter((v) => typeof v === "number"));
  const recent = [...mine].slice(-RECENT);
  const recentStats = analyze(recent).person[memberId];
  const tally = (x, id) => ({ name: nameOf(id), matches: x.m, wins: x.w, winRate: pct(x), pointDiff: pointDiff(x) });

  const partners = Object.values(st.pair)
    .filter((q) => q.ids.includes(memberId))
    .map((q) => tally(q, q.ids.find((id) => id !== memberId)));
  const enough = partners.filter((q) => q.matches >= MIN_MATCHES);
  const bestPartner = [...enough].sort((x, y) => y.winRate - x.winRate || y.matches - x.matches)[0] ?? null;
  const worstPartner = [...enough].sort((x, y) => x.winRate - y.winRate || y.matches - x.matches)[0] ?? null;
  const usualPartner = [...partners].sort((x, y) => y.matches - x.matches)[0] ?? null;
  const rivals = Object.entries(st.h2h[memberId] || {}).map(([id, x]) => tally(x, id)).filter((x) => x.matches >= MIN_MATCHES);
  const toughest = [...rivals].sort((x, y) => x.winRate - y.winRate || y.matches - x.matches)[0] ?? null;
  const favourite = [...rivals].sort((x, y) => y.winRate - x.winRate || y.matches - x.matches)[0] ?? null;
  const came = attendance(data.sessions, memberId, member.joinedOn);
  const profile = formProfile(data.matches, memberId);
  const levelWord = { sure: "rõ ràng", hint: "có dấu hiệu", maybe: "chưa chắc" };

  return {
    name: member.name,
    level: member.level,
    elo: Math.round(member.elo),
    eloRank: ranked.findIndex((m) => m.id === memberId) + 1 || null,
    activeMembers: ranked.length,
    eloLast4Weeks: Math.round(eloChange(data.eloBySession, memberId, member.elo)),
    eloPeak: Math.round(peak),
    matches: me.m,
    wins: me.w,
    winRate: pct(me),
    pointDiff: pointDiff(me),
    recentForm: recent.map((m) => ((m.a.includes(memberId) ? m.sa > m.sb : m.sb > m.sa) ? "T" : "B")).join(""),
    recentWinRate: recentStats ? pct(recentStats) : null,
    currentStreak: me.current ? { type: me.current.won ? "thắng" : "thua", length: me.current.n } : null,
    bestWinStreak: me.bestStreak,
    closeMatches: { won: me.closeW, lost: me.closeL },
    upsetWins: me.upsetW,
    sessionsAttended: { came: came.came, held: came.held },
    lastPlayed: mine.at(-1)?.date ?? null,
    bestPartner,
    worstPartner: worstPartner && worstPartner.name !== bestPartner?.name ? worstPartner : null,
    usualPartner,
    toughestOpponent: toughest,
    favouriteOpponent: favourite && favourite.name !== toughest?.name ? favourite : null,
    // Wins against what ELO expected and the patterns the numbers bear out (Hồ sơ phong độ); only these may be named.
    versusElo: profile ? { matches: profile.overall.m, wins: profile.overall.w, eloExpected: Math.round(profile.overall.exp * 10) / 10, confidence: levelWord[profile.overall.level] } : null,
    patterns: profile ? profile.portrait.map((f) => ({ title: f.title, detail: f.text, confidence: levelWord[f.level] })) : [],
  };
}

/** A short fingerprint of the member's results and ELO, so a comment is rewritten only after they change. */
export function memberRecapSource(data, memberId) {
  const mine = data.matches.filter((m) => m.a.includes(memberId) || m.b.includes(memberId)).map((m) => [m.id, m.sa, m.sb]);
  const member = data.members.find((m) => m.id === memberId);
  return JSON.stringify([mine, Math.round(member?.elo ?? 0)]);
}

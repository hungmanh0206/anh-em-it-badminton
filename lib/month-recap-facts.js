// The facts of one closed month, worked out in code so the AI summary only has to write them up and never has to
// count. Pure: it takes the rows the server already loaded and returns plain data.

const isScored = (match) => Number.isInteger(match.score_a) && Number.isInteger(match.score_b) && match.score_a !== match.score_b;
const round1 = (value) => Math.round(value * 10) / 10;
const pct = (wins, played) => (played ? Math.round((wins / played) * 100) : 0);
const fmtDate = (key) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

/**
 * @param {{ month: string,
 *   results: { member_id: string, rank: number, total_points: number, point_diff: number, matches_played: number, level_next_month: number|string }[],
 *   previousLevels?: Record<string, number|string>,
 *   sessions: { id: string, session_date: string }[],
 *   matches: { id: string, session_id: string, match_no: number, team_a: string[], team_b: string[], score_a: number|null, score_b: number|null }[],
 *   names: Record<string, string>,
 *   eloChanges?: { member_id: string, match_id: string, elo_change: number|string }[] }} input
 */
export function buildMonthRecapFacts({ month, results, previousLevels = {}, sessions, matches, names, eloChanges = [] }) {
  const nameOf = (id) => names[id] || "?";
  const dateOf = new Map(sessions.map((session) => [session.id, session.session_date]));
  const played = matches.filter((match) => isScored(match) && dateOf.has(match.session_id));
  const wins = new Map();
  const pairs = new Map();
  let biggest = null;

  played.forEach((match) => {
    const aWon = match.score_a > match.score_b;
    const winners = aWon ? match.team_a : match.team_b;
    winners.forEach((id) => wins.set(id, (wins.get(id) ?? 0) + 1));
    [[match.team_a, aWon], [match.team_b, !aWon]].forEach(([team, won]) => {
      const key = [...team].sort().join("+");
      const pair = pairs.get(key) ?? { names: [...team].map(nameOf).sort(), played: 0, wins: 0 };
      pair.played += 1;
      if (won) pair.wins += 1;
      pairs.set(key, pair);
    });
    const margin = Math.abs(match.score_a - match.score_b);
    if (!biggest || margin > biggest.margin) {
      biggest = { date: fmtDate(dateOf.get(match.session_id)), winners: winners.map(nameOf), losers: (aWon ? match.team_b : match.team_a).map(nameOf), score: `${Math.max(match.score_a, match.score_b)}-${Math.min(match.score_a, match.score_b)}`, margin };
    }
  });

  const matchIds = new Set(played.map((match) => match.id));
  const eloByMember = new Map();
  eloChanges.filter((change) => matchIds.has(change.match_id)).forEach((change) => {
    eloByMember.set(change.member_id, (eloByMember.get(change.member_id) ?? 0) + (Number(change.elo_change) || 0));
  });

  const standings = results
    .filter((row) => row.matches_played > 0)
    .sort((a, b) => a.rank - b.rank)
    .map((row) => ({
      rank: row.rank,
      name: nameOf(row.member_id),
      points: row.total_points,
      pointDiff: row.point_diff,
      matches: row.matches_played,
      wins: wins.get(row.member_id) ?? 0,
      winRate: pct(wins.get(row.member_id) ?? 0, row.matches_played),
      eloChange: round1(eloByMember.get(row.member_id) ?? 0),
      memberId: row.member_id,
    }));

  const byElo = [...standings].sort((a, b) => b.eloChange - a.eloChange);
  const pairList = [...pairs.values()].filter((pair) => pair.played >= 2).sort((a, b) => b.wins - a.wins || pct(b.wins, b.played) - pct(a.wins, a.played));
  const level = (value) => Number(value) || null;
  const levelChanges = results
    .filter((row) => level(previousLevels[row.member_id]) && level(row.level_next_month) && level(previousLevels[row.member_id]) !== level(row.level_next_month))
    .map((row) => ({ name: nameOf(row.member_id), from: level(previousLevels[row.member_id]), to: level(row.level_next_month) }));
  const most = standings.reduce((best, row) => (row.matches > (best?.matches ?? 0) ? row : best), null);
  const [year, monthIndex] = month.split("-").map(Number);
  const strip = ({ memberId, ...row }) => (void memberId, row);

  return {
    month: `Tháng ${monthIndex}/${year}`,
    sessionCount: new Set(played.map((match) => match.session_id)).size,
    matchCount: played.length,
    playerCount: standings.length,
    champion: standings[0] ? strip(standings[0]) : null,
    podium: standings.slice(0, 3).map(strip),
    standings: standings.map(strip),
    eloTopGain: byElo[0] && byElo[0].eloChange > 0 ? { name: byElo[0].name, eloChange: byElo[0].eloChange } : null,
    eloTopLoss: byElo.at(-1) && byElo.at(-1).eloChange < 0 ? { name: byElo.at(-1).name, eloChange: byElo.at(-1).eloChange } : null,
    bestPair: pairList[0] && pairList[0].wins > 0 ? { ...pairList[0], winRate: pct(pairList[0].wins, pairList[0].played) } : null,
    mostMatches: most ? { name: most.name, matches: most.matches } : null,
    biggestWin: biggest,
    levelChanges,
  };
}

/** A short fingerprint of the month's results, so a summary is rewritten only when they change. */
export function monthRecapSource({ results, matches }) {
  const rows = [...results].sort((a, b) => String(a.member_id).localeCompare(String(b.member_id))).map((row) => [row.member_id, row.rank, row.total_points, row.point_diff, row.matches_played, String(row.level_next_month)]);
  const games = matches.filter(isScored).map((match) => [match.session_id, match.match_no, match.team_a, match.team_b, match.score_a, match.score_b]).sort((a, b) => `${a[0]}-${a[1]}`.localeCompare(`${b[0]}-${b[1]}`));
  return JSON.stringify([rows, games]);
}

// The facts of one played session, worked out in code so the AI recap only has to write them up and never has
// to count. Pure: it takes the rows the server already loaded and returns plain data.

const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

const isScored = (match) => Number.isInteger(match.score_a) && Number.isInteger(match.score_b) && match.score_a !== match.score_b;
const round1 = (value) => Math.round(value * 10) / 10;

/**
 * @param {{ sessionDate: string, matches: { id: string, match_no: number, team_a: string[], team_b: string[], score_a: number|null, score_b: number|null }[],
 *   names: Record<string, string>, eloChanges?: { member_id: string, match_id: string, elo_change: number|string, elo_after: number|string }[] }} input
 */
export function buildSessionRecapFacts({ sessionDate, matches, names, eloChanges = [] }) {
  const played = matches.filter(isScored).sort((a, b) => a.match_no - b.match_no);
  const nameOf = (id) => names[id] || "?";
  const players = new Map();
  const player = (id) => {
    if (!players.has(id)) players.set(id, { name: nameOf(id), played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, eloChange: 0, eloAfter: null });
    return players.get(id);
  };
  const pairs = new Map();

  const matchFacts = played.map((match) => {
    const aWon = match.score_a > match.score_b;
    const sides = [[match.team_a, match.score_a, match.score_b, aWon], [match.team_b, match.score_b, match.score_a, !aWon]];
    sides.forEach(([team, scored, conceded, won]) => {
      team.forEach((id) => {
        const row = player(id);
        row.played += 1;
        row.pointsFor += scored;
        row.pointsAgainst += conceded;
        if (won) row.wins += 1; else row.losses += 1;
      });
      const key = [...team].sort().join("+");
      const pair = pairs.get(key) ?? { names: [...team].map(nameOf).sort(), played: 0, wins: 0 };
      pair.played += 1;
      if (won) pair.wins += 1;
      pairs.set(key, pair);
    });
    return {
      no: match.match_no,
      teamA: match.team_a.map(nameOf),
      teamB: match.team_b.map(nameOf),
      score: `${match.score_a}-${match.score_b}`,
      winners: (aWon ? match.team_a : match.team_b).map(nameOf),
      margin: Math.abs(match.score_a - match.score_b),
    };
  });

  // ELO: the sum of this session's changes per player, and where each one ended up after their last match here.
  const matchOrder = new Map(played.map((match) => [match.id, match.match_no]));
  [...eloChanges]
    .filter((change) => matchOrder.has(change.match_id))
    .sort((a, b) => matchOrder.get(a.match_id) - matchOrder.get(b.match_id))
    .forEach((change) => {
      if (!players.has(change.member_id)) return;
      const row = players.get(change.member_id);
      row.eloChange += Number(change.elo_change) || 0;
      row.eloAfter = Number(change.elo_after);
    });

  const playerFacts = [...players.values()]
    .map((row) => ({ ...row, pointDiff: row.pointsFor - row.pointsAgainst, eloChange: round1(row.eloChange), eloAfter: row.eloAfter === null ? null : Math.round(row.eloAfter) }))
    .sort((a, b) => b.wins - a.wins || b.pointDiff - a.pointDiff || a.name.localeCompare(b.name, "vi"));
  const margins = matchFacts.map((match) => match.margin);
  const minMargin = Math.min(...margins);
  const maxMargin = Math.max(...margins);
  const date = new Date(`${sessionDate}T00:00:00`);

  return {
    date: `${WEEKDAYS[date.getDay()]}, ${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`,
    matchCount: matchFacts.length,
    playerCount: playerFacts.length,
    matches: matchFacts,
    players: playerFacts,
    unbeaten: playerFacts.filter((row) => row.losses === 0).map((row) => row.name),
    winless: playerFacts.filter((row) => row.wins === 0).map((row) => row.name),
    closestMatches: matchFacts.filter((match) => match.margin === minMargin).map((match) => match.no),
    biggestWins: matchFacts.filter((match) => match.margin === maxMargin).map((match) => match.no),
    bestPairs: [...pairs.values()].filter((pair) => pair.played >= 2 && pair.wins === pair.played),
    eloGainer: playerFacts.reduce((best, row) => (row.eloChange > (best?.eloChange ?? 0) ? row : best), null)?.name ?? null,
    eloLoser: playerFacts.reduce((worst, row) => (row.eloChange < (worst?.eloChange ?? 0) ? row : worst), null)?.name ?? null,
  };
}

/** A short fingerprint of the results, so a recap is rewritten only when a score or a line-up changes. */
export function sessionRecapSource(matches) {
  return JSON.stringify(matches.filter(isScored).sort((a, b) => a.match_no - b.match_no).map((match) => [match.match_no, match.team_a, match.team_b, match.score_a, match.score_b]));
}

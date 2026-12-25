// How far each member has moved in a ranking since the week before: the ranking now against the ranking
// as it stood before the latest session with scores (the club plays once a week). Plain JS so node --test runs it.
// Both return { [username]: places moved }, positive = up. A member with no place to compare is left out.

const isScored = (match) =>
  Array.isArray(match.team_a) && Array.isArray(match.team_b) &&
  typeof match.score_a === "number" && typeof match.score_b === "number" && match.score_a !== match.score_b;

const scoredSessions = (sessions) => sessions
  .filter((session) => (session.matches || []).some(isScored))
  .sort((a, b) => a.session_date.localeCompare(b.session_date));

/**
 * The monthly ranking. `rows` is the ranking as shown (best first, with username and matches); `sessions` are
 * sessions with their matches (team ids are member ids); `members` maps a member id to { username, name }.
 * The first session of a month has no week before it, so nobody moves.
 */
export function monthRankMoves({ rows, sessions, month, nextMonth, members }) {
  const inMonth = scoredSessions(sessions.filter((session) => session.session_date >= month && session.session_date < nextMonth));
  if (inMonth.length < 2) return {};
  const totals = new Map();
  for (const session of inMonth.slice(0, -1)) {
    for (const match of (session.matches || []).filter(isScored)) {
      const aWon = match.score_a > match.score_b;
      const add = (id, won, pointsFor, pointsAgainst) => {
        const current = totals.get(id) ?? { points: 0, won: 0, lost: 0, matches: 0 };
        totals.set(id, { points: current.points + (won ? 1 : 0), won: current.won + pointsFor, lost: current.lost + pointsAgainst, matches: current.matches + 1 });
      };
      match.team_a.forEach((id) => add(id, aWon, match.score_a, match.score_b));
      match.team_b.forEach((id) => add(id, !aWon, match.score_b, match.score_a));
    }
  }
  // Same order as the ranking itself: points, difference, points won, fewer matches, then name.
  const before = [...totals.entries()].flatMap(([id, total]) => {
    const member = members.get(id);
    return member?.username ? [{ ...total, username: member.username, name: member.name || "" }] : [];
  }).sort((a, b) =>
    b.points - a.points ||
    (b.won - b.lost) - (a.won - a.lost) ||
    b.won - a.won ||
    a.matches - b.matches ||
    a.name.localeCompare(b.name, "vi"));
  const rankBefore = new Map(before.map((row, index) => [row.username, index + 1]));
  const moves = {};
  rows.forEach((row, index) => {
    const was = row.username && row.matches > 0 ? rankBefore.get(row.username) : undefined;
    if (was) moves[row.username] = was - (index + 1);
  });
  return moves;
}

/**
 * The ELO ranking. `rows` are the ranked rows (memberId, username, eloRating, rank); `history` holds each member's
 * ELO before every match (elo_history). Members who played the latest session go back to their ELO before its
 * first match, everyone else keeps theirs, and the ranking is redone in the same order as rankEloPlayers.
 * If the history does not cover every match of that session, nobody moves rather than showing a wrong move.
 */
export function eloRankMoves({ rows, sessions, history }) {
  const latest = scoredSessions(sessions).at(-1);
  if (!latest || !rows.length) return {};
  const matches = (latest.matches || []).filter(isScored);
  const matchNo = new Map(matches.map((match) => [String(match.id), match.match_no]));
  const covered = new Map();
  const firstBefore = new Map();
  for (const entry of history) {
    const no = matchNo.get(String(entry.match_id));
    if (no === undefined) continue;
    covered.set(String(entry.match_id), (covered.get(String(entry.match_id)) ?? 0) + 1);
    const seen = firstBefore.get(entry.member_id);
    if (!seen || no < seen.no) firstBefore.set(entry.member_id, { no, rating: Number(entry.elo_before) });
  }
  if (matches.some((match) => (covered.get(String(match.id)) ?? 0) < 4)) return {};
  const before = rows.map((row) => ({ ...row, was: firstBefore.get(row.memberId)?.rating ?? row.eloRating }))
    .sort((a, b) => b.was - a.was || String(a.memberId).localeCompare(String(b.memberId), "vi"));
  const rankBefore = new Map(before.map((row, index) => [row.memberId, index + 1]));
  const moves = {};
  for (const row of rows) {
    const was = rankBefore.get(row.memberId);
    if (row.username && was) moves[row.username] = was - row.rank;
  }
  return moves;
}

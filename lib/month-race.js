// The month's title race: each member's chance to finish first, by playing the rest of the month many times over.
// Pure and seeded, so the same standings give the same chances (and the AI comment is not rewritten for nothing).
//
// Each simulated session: every member comes with their usual attendance rate; if at least 5 come, everyone plays
// 4 matches with random partners and opponents (as balanced in number as the real schedules); each match is won by
// ELO (team = the pair's average, scale 400, as in the app); a win is +1 point, and the margin (3–15) moves the point
// difference. The month's ranking rule decides: points, then point difference, then points won, then fewer matches.

export const RACE_RUNS = 4000;

// mulberry32: small, fast, good enough for a simulation.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seedOf = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/**
 * @param {{ players: { id: string, name: string, elo: number, attendance: number, points: number, pointDiff: number, pointsFor: number, matches: number }[],
 *   sessionsLeft: number, runs?: number, scale?: number }} input
 * @returns {{ id: string, name: string, chance: number, points: number }[]} chance in 0–1, best first
 */
export function simulateMonthRace({ players, sessionsLeft, runs = RACE_RUNS, scale = 400 }) {
  if (!players.length) return [];
  const rand = random(seedOf(JSON.stringify([players.map((p) => [p.id, Math.round(p.elo), p.points, p.pointDiff, p.matches, Math.round(p.attendance * 100)]), sessionsLeft])));
  const wins = new Map(players.map((p) => [p.id, 0]));
  const n = players.length;
  const points = new Float64Array(n), diff = new Float64Array(n), pf = new Float64Array(n), played = new Float64Array(n);
  const left = new Int32Array(n);

  for (let run = 0; run < runs; run += 1) {
    players.forEach((p, i) => { points[i] = p.points; diff[i] = p.pointDiff; pf[i] = p.pointsFor; played[i] = p.matches; });
    for (let s = 0; s < sessionsLeft; s += 1) {
      const here = [];
      for (let i = 0; i < n; i += 1) if (rand() < players[i].attendance) here.push(i);
      if (here.length < 5) continue;
      here.forEach((i) => { left[i] = 4; });
      // As many matches as players (4 each, 4 per match): each time, the four with the most matches still to play.
      for (let m = 0; m < here.length; m += 1) {
        const pick = here.filter((i) => left[i] > 0).map((i) => [i, left[i] + rand()]).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([i]) => i);
        if (pick.length < 4) break;
        // Random split into two pairs.
        for (let k = 3; k > 0; k -= 1) { const j = Math.floor(rand() * (k + 1)); [pick[k], pick[j]] = [pick[j], pick[k]]; }
        const [a1, a2, b1, b2] = pick;
        const eloA = (players[a1].elo + players[a2].elo) / 2, eloB = (players[b1].elo + players[b2].elo) / 2;
        const aWins = rand() < 1 / (1 + 10 ** ((eloB - eloA) / scale));
        const margin = 3 + Math.floor(rand() * 13);
        const [w1, w2, l1, l2] = aWins ? [a1, a2, b1, b2] : [b1, b2, a1, a2];
        for (const i of [w1, w2]) { points[i] += 1; diff[i] += margin; pf[i] += 21; }
        for (const i of [l1, l2]) { diff[i] -= margin; pf[i] += 21 - margin; }
        for (const i of pick) { left[i] -= 1; played[i] += 1; }
      }
    }
    let best = 0;
    for (let i = 1; i < n; i += 1) {
      const better = points[i] - points[best] || diff[i] - diff[best] || pf[i] - pf[best] || played[best] - played[i];
      if (better > 0) best = i;
    }
    wins.set(players[best].id, wins.get(players[best].id) + 1);
  }

  return players
    .map((p) => ({ id: p.id, name: p.name, chance: wins.get(p.id) / runs, points: p.points }))
    .sort((x, y) => y.chance - x.chance || y.points - x.points || x.name.localeCompare(y.name, "vi"));
}

// Personal badges, worked out from the club's results (the stats payload, lib/stats.js) and the monthly levels. Pure.
//
// Each badge honours the one best member (everyone tied for best, when there is a tie); `score` ranks those who qualify:
//   streak5     Chuỗi 5 trận thắng      the longest winning run in the club, at least 5
//   upsetKing   Vua ngược kèo           the most wins where ELO gave the team under 40%, at least 3
//   dedicated   Chăm chỉ                the most sessions attended
//   perfectPair Cặp đôi hoàn hảo        the pair with the best win rate together (at least 3 matches), more wins first
//   level1      Lên Level 1 lần đầu     the latest to reach Level 1 for the first time

export const BADGES = [
  { id: "streak5", name: "Chuỗi 5 trận thắng", rule: "Chuỗi thắng dài nhất CLB, từ 5 trận liên tiếp" },
  { id: "upsetKing", name: "Vua ngược kèo", rule: "Thắng nhiều nhất khi ELO cho dưới 40%, từ 3 lần" },
  { id: "dedicated", name: "Chăm chỉ", rule: "Đi nhiều buổi nhất CLB" },
  { id: "perfectPair", name: "Cặp đôi hoàn hảo", rule: "Cặp có tỉ lệ thắng cao nhất khi đánh chung (từ 3 trận)" },
  { id: "level1", name: "Lên Level 1 lần đầu", rule: "Người mới nhất lên Level 1 lần đầu" },
];

export const STREAK_FOR_BADGE = 5;
export const UPSETS_FOR_BADGE = 3;
export const UPSET_CHANCE = 0.4;
export const PAIR_MIN_MATCHES = 3;

const byOrder = (x, y) => (x.date === y.date ? x.no - y.no : x.date < y.date ? -1 : 1);

/**
 * @param {{ matches: { date: string, no: number, a: string[], b: string[], sa: number, sb: number, expA: number|null }[],
 *   sessions: { date: string, present: string[] }[] }} data
 * @param {{ names: Record<string, string>, levelOneMonths: Record<string, string[]>, levelOneNow: string[] }} extra
 *   levelOneMonths: member id → months ("YYYY-MM-01") they were Level 1; levelOneNow: ids in Level 1 now
 * @returns {Record<string, { id: string, earned: boolean, score: number, detail: string, since?: string }[]>} by member id
 *   `earned` means the member qualifies; the board shows only those with the best `score` (lib/badges-server.ts).
 */
export function computeBadges(data, { names, levelOneMonths = {}, levelOneNow = [] }) {
  const matches = [...data.matches].sort(byOrder);
  const ids = Object.keys(names);
  const out = Object.fromEntries(ids.map((id) => [id, []]));
  const won = (m, id) => (m.a.includes(id) ? m.sa > m.sb : m.sb > m.sa);

  // Streaks and upsets, walking the matches in order.
  ids.forEach((id) => {
    let run = 0, best = 0, streakDate = null, upsets = 0, upsetDate = null; // dates: when the badge was first earned
    matches.filter((m) => m.a.includes(id) || m.b.includes(id)).forEach((m) => {
      if (won(m, id)) {
        run += 1;
        if (run > best) best = run;
        if (run === STREAK_FOR_BADGE && !streakDate) streakDate = m.date;
        if (typeof m.expA === "number") {
          const chance = m.a.includes(id) ? m.expA : 1 - m.expA;
          if (chance < UPSET_CHANCE) { upsets += 1; if (upsets === UPSETS_FOR_BADGE) upsetDate = m.date; }
        }
      } else run = 0;
    });
    out[id].push(streakDate
      ? { id: "streak5", earned: true, score: best, detail: `Chuỗi thắng dài nhất: ${best} trận liên tiếp` }
      : { id: "streak5", earned: false, score: best, detail: `Chuỗi thắng dài nhất: ${best}/${STREAK_FOR_BADGE}` });
    out[id].push(upsetDate
      ? { id: "upsetKing", earned: true, score: upsets, detail: `${upsets} lần thắng khi ELO cho dưới ${UPSET_CHANCE * 100}%` }
      : { id: "upsetKing", earned: false, score: upsets, detail: `${upsets}/${UPSETS_FOR_BADGE} lần thắng ngược kèo` });
  });

  // Chăm chỉ: the most sessions attended (everyone tied at the top holds it).
  const came = Object.fromEntries(ids.map((id) => [id, data.sessions.filter((s) => s.present.includes(id)).length]));
  const most = Math.max(0, ...Object.values(came));
  ids.forEach((id) => out[id].push(most > 0 && came[id] === most
    ? { id: "dedicated", earned: true, score: came[id], detail: `Đi ${came[id]}/${data.sessions.length} buổi, nhiều nhất CLB` }
    : { id: "dedicated", earned: false, score: came[id], detail: `Đi ${came[id]}/${data.sessions.length} buổi · người dẫn đầu ${most} buổi` }));

  // Cặp đôi hoàn hảo: the best win rate together (at least PAIR_MIN_MATCHES), more wins breaking a tie.
  const pairs = new Map();
  matches.forEach((m) => [[m.a, m.sa > m.sb], [m.b, m.sb > m.sa]].forEach(([team, w]) => {
    const key = [...team].sort().join("|");
    const pair = pairs.get(key) ?? { ids: [...team].sort(), m: 0, w: 0 };
    pair.m += 1; if (w) pair.w += 1;
    pairs.set(key, pair);
  }));
  const ranked = [...pairs.values()].filter((p) => p.m >= PAIR_MIN_MATCHES).sort((x, y) => y.w / y.m - x.w / x.m || y.w - x.w);
  const top = ranked[0];
  const holders = top ? ranked.filter((p) => p.w / p.m === top.w / top.m && p.w === top.w) : [];
  ids.forEach((id) => {
    const pair = holders.find((p) => p.ids.includes(id));
    if (pair) {
      const mate = names[pair.ids.find((x) => x !== id)] ?? "?";
      out[id].push({ id: "perfectPair", earned: true, score: 1, detail: `Cùng ${mate}: thắng ${pair.w}/${pair.m} trận khi đánh chung` });
    } else {
      const mine = ranked.filter((p) => p.ids.includes(id))[0];
      out[id].push({ id: "perfectPair", earned: false, score: 0, detail: mine ? `Cặp tốt nhất: cùng ${names[mine.ids.find((x) => x !== id)] ?? "?"} ${mine.w}/${mine.m}` : `Chưa có cặp nào đánh chung từ ${PAIR_MIN_MATCHES} trận` });
    }
  });

  // Lên Level 1 lần đầu: the first month in Level 1, or Level 1 right now.
  ids.forEach((id) => {
    const months = [...(levelOneMonths[id] ?? [])].sort();
    // The score is the month of the first time in Level 1 (YYYYMM), so the latest newcomer ranks first.
    if (months.length) out[id].push({ id: "level1", earned: true, score: Number(months[0].slice(0, 7).replace("-", "")), detail: `Lần đầu Level 1: tháng ${Number(months[0].slice(5, 7))}/${months[0].slice(0, 4)}` });
    else if (levelOneNow.includes(id)) out[id].push({ id: "level1", earned: true, score: 999999, detail: "Vừa vào Level 1 theo ELO hiện tại" });
    else out[id].push({ id: "level1", earned: false, score: 0, detail: "Chưa từng lên Level 1" });
  });
  return out;
}

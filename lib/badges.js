// Personal badges, worked out from the club's results (the stats payload, lib/stats.js). Pure.
//
// Each badge honours the one best member (everyone tied for best, when there is a tie); `score` ranks those who qualify:
//   streak5     Chuỗi thắng dài nhất    the longest winning run in the club (ids kept from the first names: they key the
//                                       icons and the stored AI lines)
//   upsetKing   Vua ngược kèo           the most wins where ELO gave the team under 40%, at least 3
//   dedicated   Chăm chỉ                the most sessions attended
//   perfectPair Cặp đôi hoàn hảo        the pair with the best win rate together (at least 3 matches), more wins first
//   perfectDay  Buổi hoàn hảo           the most sessions where the member won every match they played (at least 3)
//   clutch      Bản lĩnh sát nút        the most wins by 1–2 points, then the best win rate in such matches
//   hotForm     Phong độ hủy diệt       the most wins in one's last 10 matches, then the point difference over them
//   level1      Nỗ lực leo hạng         the most places climbed on the ELO ranking over the last 4 sessions, then the
//                                       biggest ELO gain over them

export const CLIMB_SESSIONS = 4;
export const PERFECT_DAY_MIN = 3;
export const CLOSE_WIN_MARGIN = 2;
export const FORM_MATCHES = 10;

export const BADGES = [
  { id: "streak5", name: "Chuỗi thắng dài nhất", rule: "Chuỗi trận thắng liên tiếp dài nhất CLB" },
  { id: "upsetKing", name: "Vua ngược kèo", rule: "Thắng nhiều nhất khi ELO cho dưới 40%, từ 3 lần" },
  { id: "dedicated", name: "Chăm chỉ", rule: "Đi nhiều buổi nhất CLB" },
  { id: "perfectPair", name: "Cặp đôi hoàn hảo", rule: "Cặp có tỉ lệ thắng cao nhất khi đánh chung (từ 3 trận)" },
  { id: "perfectDay", name: "Buổi hoàn hảo", rule: "Nhiều buổi thắng trọn mọi trận nhất" },
  { id: "clutch", name: "Bản lĩnh sát nút", rule: "Thắng nhiều trận cách nhau 1–2 điểm nhất" },
  { id: "hotForm", name: "Phong độ hủy diệt", rule: `Thắng nhiều nhất trong ${FORM_MATCHES} trận gần nhất` },
  { id: "level1", name: "Nỗ lực leo hạng", rule: `Leo nhiều bậc nhất trên BXH ELO trong ${CLIMB_SESSIONS} buổi gần nhất` },
];

export const UPSETS_FOR_BADGE = 3;
export const UPSET_CHANCE = 0.4;
export const PAIR_MIN_MATCHES = 3;

const byOrder = (x, y) => (x.date === y.date ? x.no - y.no : x.date < y.date ? -1 : 1);

/**
 * @param {{ matches: { date: string, no: number, a: string[], b: string[], sa: number, sb: number, expA: number|null }[],
 *   sessions: { date: string, present: string[] }[] }} data
 * @param {{ names: Record<string, string>, eloNow: Record<string, number> }} extra
 *   names: the active members; eloNow: their ELO right now
 * @returns {Record<string, { id: string, earned: boolean, score: number, detail: string, since?: string }[]>} by member id
 *   `earned` means the member qualifies; the board shows only those with the best `score` (lib/badges-server.ts).
 */
export function computeBadges(data, { names, eloNow = {} }) {
  const matches = [...data.matches].sort(byOrder);
  const ids = Object.keys(names);
  const out = Object.fromEntries(ids.map((id) => [id, []]));
  const won = (m, id) => (m.a.includes(id) ? m.sa > m.sb : m.sb > m.sa);

  // Streaks and upsets, walking the matches in order.
  ids.forEach((id) => {
    let run = 0, best = 0, upsets = 0, upsetDate = null;
    matches.filter((m) => m.a.includes(id) || m.b.includes(id)).forEach((m) => {
      if (won(m, id)) {
        run += 1;
        if (run > best) best = run;
        if (typeof m.expA === "number") {
          const chance = m.a.includes(id) ? m.expA : 1 - m.expA;
          if (chance < UPSET_CHANCE) { upsets += 1; if (upsets === UPSETS_FOR_BADGE) upsetDate = m.date; }
        }
      } else run = 0;
    });
    out[id].push({ id: "streak5", earned: best > 0, score: best, detail: best ? `${best} trận thắng liên tiếp` : "Chưa có trận thắng" });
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

  // Buổi hoàn hảo: sessions where the member won every match they played there (at least PERFECT_DAY_MIN of them).
  // Bản lĩnh sát nút: wins by CLOSE_WIN_MARGIN points or fewer, then the win rate in such matches.
  ids.forEach((id) => {
    const mine = matches.filter((m) => m.a.includes(id) || m.b.includes(id));
    const byDate = new Map();
    mine.forEach((m) => byDate.set(m.date, [...(byDate.get(m.date) ?? []), m]));
    const perfect = [...byDate.values()].filter((list) => list.length >= PERFECT_DAY_MIN && list.every((m) => won(m, id))).length;
    out[id].push({ id: "perfectDay", earned: perfect > 0, score: perfect, detail: perfect ? `${perfect} buổi thắng trọn mọi trận` : "Chưa có buổi nào thắng trọn" });
    const close = mine.filter((m) => Math.abs(m.sa - m.sb) <= CLOSE_WIN_MARGIN);
    const closeWins = close.filter((m) => won(m, id)).length;
    const rate = close.length ? Math.round((closeWins / close.length) * 100) : 0;
    out[id].push({ id: "clutch", earned: closeWins > 0, score: closeWins * 1000 + rate, detail: close.length ? `${closeWins} trận thắng sát nút · thắng ${closeWins}/${close.length} trận sát nút` : "Chưa có trận sát nút" });
  });

  // Phong độ hủy diệt: wins in the member's last FORM_MATCHES matches, then the point difference over them.
  ids.forEach((id) => {
    const last = matches.filter((m) => m.a.includes(id) || m.b.includes(id)).slice(-FORM_MATCHES);
    const wins = last.filter((m) => won(m, id)).length;
    const diff = last.reduce((sum, m) => sum + (m.a.includes(id) ? m.sa - m.sb : m.sb - m.sa), 0);
    const detail = last.length ? `Thắng ${wins}/${last.length} trận gần nhất · hiệu số ${diff > 0 ? "+" : ""}${diff}` : "Chưa đấu trận nào";
    // Counted once the member has a full run of FORM_MATCHES matches.
    out[id].push({ id: "hotForm", earned: last.length >= FORM_MATCHES && wins > 0, score: wins * 10000 + diff, detail });
  });

  // Nỗ lực leo hạng: places climbed on the ELO ranking (active members) since CLIMB_SESSIONS sessions ago, then the
  // ELO gained over them. Ratings then come from the stats' ELO after each session (carried over missed sessions).
  const elo = data.eloBySession ?? [];
  const then = elo[Math.max(0, elo.length - 1 - CLIMB_SESSIONS)]?.r ?? {};
  const rankOf = (ratings) => {
    const order = [...ids].sort((x, y) => (ratings[y] ?? 0) - (ratings[x] ?? 0));
    return Object.fromEntries(order.map((id, index) => [id, index + 1]));
  };
  const rankThen = rankOf(Object.fromEntries(ids.map((id) => [id, then[id] ?? eloNow[id] ?? 0])));
  const rankNow = rankOf(Object.fromEntries(ids.map((id) => [id, eloNow[id] ?? 0])));
  ids.forEach((id) => {
    const climbed = rankThen[id] - rankNow[id];
    const gained = Math.round((eloNow[id] ?? 0) - (then[id] ?? eloNow[id] ?? 0));
    const detail = `${climbed > 0 ? `Leo ${climbed} bậc` : climbed < 0 ? `Tụt ${-climbed} bậc` : "Giữ nguyên hạng"} (hạng ${rankThen[id]} → ${rankNow[id]}) · ${gained >= 0 ? "+" : ""}${gained} ELO`;
    // Ranked by places first, then by ELO gained (a climb of one place outranks any gain without one).
    out[id].push({ id: "level1", earned: climbed > 0, score: climbed * 100000 + gained, detail });
  });
  return out;
}

/**
 * The holders of one badge: the best `score` among those who qualify (everyone tied for it), as the Hall shows them.
 * @param {{ id: string, username: string, name: string }[]} members the active members
 * @param {ReturnType<typeof computeBadges>} byMember
 * @param {string} badgeId
 * @returns {{ username: string, name: string, detail: string }[]}
 */
export function badgeHolders(members, byMember, badgeId) {
  const rows = members.map((m) => ({ username: m.username, name: m.name, ...byMember[m.id].find((b) => b.id === badgeId) }));
  const qualified = rows.filter((row) => row.earned);
  const best = Math.max(-Infinity, ...qualified.map((row) => row.score));
  return qualified.filter((row) => row.score === best).map(({ username, name, detail }) => ({ username, name, detail }));
}

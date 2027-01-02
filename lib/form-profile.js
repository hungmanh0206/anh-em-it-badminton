// «Hồ sơ phong độ» on the member page: what one member's scores say about them, worked out here so the screen and
// the AI only show and word it. Pure: it takes the stats matches (lib/stats.js buildStatsData) of the chosen range.
//
// Only the scores are known, so every figure is about results, never about technique. Each one is compared with what
// the ELO expected (the chance it gave before every match) or with the whole club, and tested. Each member is tested six
// ways, so the bars are raised for that (Bonferroni): "sure" at |z| ≥ 2.6 (about a 1-in-20 chance that any of a
// member's six findings is luck), "hint" at |z| ≥ 2.2, otherwise "maybe" (only the numbers are shown, nothing named).
// A «chân dung» line is given for sure and hint findings only, each with the matches behind it.

import { CLOSE_MARGIN, DEUCE_FROM } from "./stats.js";

export const SURE_Z = 2.6;
export const HINT_Z = 2.2;
/** Fewer matches than this in a group and it is never named, whatever the z. */
export const MIN_GROUP = 8;
export const SURE_GROUP = 16;
/** ELO chance above this is «cửa trên», below 1 − this «cửa dưới», between «cân kèo». */
export const FAVOURITE_FROM = 0.55;
export const RECENT_SESSIONS = 3;

const byOrder = (x, y) => (x.date === y.date ? x.no - y.no : x.date < y.date ? -1 : 1);

export function confidence(z, n) {
  if (!Number.isFinite(z) || n < MIN_GROUP) return "maybe";
  const size = Math.abs(z);
  // A handful of matches can swing far by luck alone, so "Rõ ràng" also needs twice the smallest group.
  if (size >= SURE_Z && n >= SURE_GROUP) return "sure";
  return size >= HINT_Z ? "hint" : "maybe";
}

/** Wins against the ELO expectation: z of (wins − expected) over the spread the expectation allows. */
// `bias`: what the club as a whole wins above the expectation per match in the same kind of match (ELO underrates
// favourites a little, for everyone), taken off so a member is compared with the club, not with the formula.
function versusExpected(rows, bias = 0) {
  const n = rows.length, w = rows.filter((r) => r.won).length, exp = rows.reduce((s, r) => s + r.exp, 0);
  const variance = rows.reduce((s, r) => s + r.exp * (1 - r.exp), 0);
  const z = variance > 0 ? (w - exp - bias * n) / Math.sqrt(variance) : 0;
  return { m: n, w, exp, diff: w - exp, z, level: confidence(z, n) };
}

/** Two win rates compared (two-proportion z): positive when the second is higher. */
function twoRates(first, second) {
  const n1 = first.m, n2 = second.m;
  if (!n1 || !n2) return 0;
  const p = (first.w + second.w) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se > 0 ? (second.w / n2 - first.w / n1) / se : 0;
}

const tally = (rows) => ({ m: rows.length, w: rows.filter((r) => r.won).length });
const rate = (t) => (t.m ? t.w / t.m : 0);
const spread = (values) => {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
};

/** Every member's rows: one per match played, with the chance ELO gave their team and where in the session it fell. */
function rowsByMember(matches) {
  const ordered = [...matches].sort(byOrder);
  const perSession = new Map();
  for (const m of ordered) perSession.set(m.date, (perSession.get(m.date) ?? 0) + 1);
  const seen = new Map();
  const rows = new Map();
  for (const m of ordered) {
    const index = (seen.get(m.date) ?? 0) + 1;
    seen.set(m.date, index);
    // The first half of a session's matches (by match number) is «đầu buổi».
    const early = index <= perSession.get(m.date) / 2;
    for (const side of ["a", "b"]) {
      const own = side === "a" ? m.sa : m.sb, other = side === "a" ? m.sb : m.sa;
      const exp = typeof m.expA === "number" ? (side === "a" ? m.expA : 1 - m.expA) : null;
      const narrow = Math.abs(own - other) <= CLOSE_MARGIN, deuce = Math.max(own, other) > DEUCE_FROM;
      const row = { date: m.date, won: own > other, pf: own, pa: other, margin: own - other, exp, early, narrow, deuce, close: narrow || deuce };
      for (const id of m[side]) rows.set(id, [...(rows.get(id) ?? []), row]);
    }
  }
  return rows;
}

const oddsOf = (exp) => (exp > FAVOURITE_FROM ? "fav" : exp < 1 - FAVOURITE_FROM ? "dog" : "even");

/**
 * @param {{ date: string, no: number, a: string[], b: string[], sa: number, sb: number, expA: number|null }[]} matches
 * @param {string} id
 */
export function formProfile(matches, id) {
  const all = rowsByMember(matches);
  const mine = all.get(id) ?? [];
  if (!mine.length) return null;
  const withExp = mine.filter((r) => r.exp !== null);
  const clubRows = [...all.values()].flat();
  const clubWithExp = clubRows.filter((r) => r.exp !== null);

  // Sessions, in order, each with the wins against the expectation.
  const dates = [...new Set(mine.map((r) => r.date))];
  const bySession = dates.map((date) => {
    const day = mine.filter((r) => r.date === date);
    const known = day.filter((r) => r.exp !== null);
    return { date, m: day.length, w: day.filter((r) => r.won).length, over: known.reduce((s, r) => s + (r.won ? 1 : 0) - r.exp, 0), known: known.length };
  });
  const recentDates = new Set(dates.slice(-RECENT_SESSIONS));
  const recent = versusExpected(withExp.filter((r) => recentDates.has(r.date)));

  const early = tally(mine.filter((r) => r.early)), late = tally(mine.filter((r) => !r.early));
  const halvesZ = twoRates(early, late);
  const halvesLevel = early.m >= MIN_GROUP && late.m >= MIN_GROUP ? confidence(halvesZ, Math.min(early.m, late.m)) : "maybe";

  const oddsFor = (key) => {
    const rows = withExp.filter((r) => oddsOf(r.exp) === key);
    const clubRowsOfKind = clubWithExp.filter((r) => oddsOf(r.exp) === key);
    const bias = clubRowsOfKind.length ? clubRowsOfKind.reduce((s, r) => s + (r.won ? 1 : 0) - r.exp, 0) / clubRowsOfKind.length : 0;
    return { ...versusExpected(rows, bias), club: rate(tally(clubRowsOfKind)) };
  };
  const odds = { fav: oddsFor("fav"), even: oddsFor("even"), dog: oddsFor("dog") };

  const closeRows = mine.filter((r) => r.close);
  const close = tally(closeRows);
  // A close match is near a coin toss: compared with half.
  const closeZ = close.m ? (close.w - close.m / 2) / Math.sqrt(close.m / 4) : 0;

  const memberSpreads = [...all.values()].filter((rows) => rows.length >= MIN_GROUP).map((rows) => spread(rows.map((r) => r.margin)));

  const base = {
    matches: mine.length,
    sessions: dates.length,
    wins: mine.filter((r) => r.won).length,
    overall: versusExpected(withExp),
    recent: { ...recent, sessions: recentDates.size },
    points: { pf: mine.reduce((s, r) => s + r.pf, 0) / mine.length, pa: mine.reduce((s, r) => s + r.pa, 0) / mine.length },
    spread: spread(mine.map((r) => r.margin)),
    clubSpread: memberSpreads.length ? memberSpreads.reduce((s, v) => s + v, 0) / memberSpreads.length : 0,
    halves: { early, late, z: halvesZ, level: halvesLevel, club: { early: rate(tally(clubRows.filter((r) => r.early))), late: rate(tally(clubRows.filter((r) => !r.early))) } },
    odds,
    close: {
      ...close, z: closeZ, level: confidence(closeZ, close.m), club: rate(tally(clubRows.filter((r) => r.close))),
      // The two kinds, shown one under the other (a deuce is often close too, so they overlap).
      narrow: { ...tally(mine.filter((r) => r.narrow)), club: rate(tally(clubRows.filter((r) => r.narrow))) },
      deuce: { ...tally(mine.filter((r) => r.deuce)), club: rate(tally(clubRows.filter((r) => r.deuce))) },
    },
    bySession,
  };
  return { ...base, portrait: portraitOf(base) };
}

const pctText = (t) => `${t.w}/${t.m} trận (${Math.round(rate(t) * 100)}%)`;
const one = (n) => (Math.round(n * 10) / 10).toLocaleString("vi-VN");

/** The findings worth naming (sure or hint), strongest first, at most three. */
export function portraitOf(p) {
  const found = [];
  const add = (key, title, text, level, z) => { if (level !== "maybe") found.push({ key, title, text, level, z: Math.abs(z) }); };
  const h = p.halves;
  add(h.z > 0 ? "slow-start" : "fades", h.z > 0 ? "Khởi động chậm" : "Đuối cuối buổi",
    `Nửa đầu buổi thắng ${pctText(h.early)}, nửa sau thắng ${pctText(h.late)}. Cả CLB đầu hay cuối buổi đều khoảng ${Math.round(h.club.early * 100)}%.`, h.level, h.z);
  const o = p.overall;
  add(o.diff > 0 ? "over" : "under", o.diff > 0 ? "Chơi vượt sức" : "Chưa đạt kỳ vọng",
    `Thắng ${o.w}/${o.m} trận, ELO dự đoán ${one(o.exp)}: ${o.diff > 0 ? "hơn" : "kém"} ${one(Math.abs(o.diff))} trận.`, o.level, o.z);
  const f = p.odds.fav;
  add(f.z > 0 ? "sure-bet" : "slips", f.z > 0 ? "Chắc kèo trên" : "Hay hụt kèo trên",
    `Được ELO cho cửa trên thắng ${pctText(f)}, cả CLB ở cửa trên thắng khoảng ${Math.round(f.club * 100)}%.`, f.level, f.z);
  const d = p.odds.dog;
  add(d.z > 0 ? "giant-killer" : "no-upsets", d.z > 0 ? "Hay lật kèo" : "Khó lật kèo",
    `Bị ELO cho cửa dưới thắng ${pctText(d)}, cả CLB ở cửa dưới thắng khoảng ${Math.round(d.club * 100)}%.`, d.level, d.z);
  const c = p.close;
  add(c.z > 0 ? "clutch" : "tight-losses", c.z > 0 ? "Bản lĩnh trận sát" : "Hay hụt trận sát",
    `Các trận sát nút và deuce thắng ${pctText(c)}, cả CLB khoảng ${Math.round(c.club * 100)}%.`, c.level, c.z);
  const r = p.recent;
  add(r.diff > 0 ? "rising" : "cooling", r.diff > 0 ? "Đang lên phong độ" : "Đang chững lại",
    `${r.sessions} buổi gần nhất thắng ${r.w}/${r.m} trận, ELO dự đoán ${one(r.exp)}.`, r.level, r.z);
  return found.sort((x, y) => (x.level === y.level ? y.z - x.z : x.level === "sure" ? -1 : 1)).slice(0, 3);
}

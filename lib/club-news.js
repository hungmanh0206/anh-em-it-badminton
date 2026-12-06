// Trang chủ › Điểm tin: the race for Level 1, the milestones and records within reach, the badges that changed hands
// at the latest session, the numbers of that session and the members' anniversaries. Pure: worked out from the stats
// payload (lib/stats-server.ts), so the server only loads the data and the screen only draws it.
import { badgeHolders, BADGES, computeBadges } from "./badges.js";

// Level 1 is the top LEVEL_ONE_SIZE active members by ELO when the month closes (ties by member id, as the close does).
export const LEVEL_ONE_SIZE = 6;
// ELO a player gains for a win over an evenly matched team (K 32 × 0.5); "about N wins" uses it.
export const EVEN_WIN_ELO = 16;
// Milestones worth calling out, and how close counts as "within reach".
export const MATCH_MILESTONES = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500];
export const WIN_MILESTONES = [10, 25, 50, 75, 100, 150, 200, 250];
export const SESSION_MILESTONES = [10, 20, 25, 30, 40, 50, 75, 100];
export const CLUB_MATCH_MILESTONES = [100, 150, 200, 250, 300, 400, 500, 750, 1000];
const NEAR_MATCHES = 4, NEAR_WINS = 3, NEAR_ELO = 20, NEAR_CLUB_MATCHES = 12;
// Anniversaries shown from this many days before the day to this many days after it.
const ANNIVERSARY_BEFORE = 7, ANNIVERSARY_AFTER = 2;

const won = (m, id) => (m.a.includes(id) ? m.sa > m.sb : m.sb > m.sa);
const plays = (m, id) => m.a.includes(id) || m.b.includes(id);
const nextOf = (list, value) => list.find((mark) => mark > value) ?? null;
const dayNumber = (key) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / 86_400_000;

/** Active members ranked by ELO, as the month close ranks them. */
export function eloRanking(members) {
  return members
    .filter((m) => m.active)
    .map((m) => ({ id: m.id, username: m.username, name: m.name, elo: m.elo, level: m.level }))
    .sort((x, y) => y.elo - x.elo || (x.id < y.id ? -1 : 1))
    .map((m, index) => ({ ...m, rank: index + 1 }));
}

/**
 * The line between Level 1 and Level 2: the two just above it and the two just below, with the ELO gap to the line
 * and roughly how many wins over an even team would close it.
 */
export function levelRace(members, { sessionsLeft }) {
  const ranked = eloRanking(members);
  if (ranked.length <= LEVEL_ONE_SIZE) return null;
  const lastIn = ranked[LEVEL_ONE_SIZE - 1], firstOut = ranked[LEVEL_ONE_SIZE];
  const rows = ranked.slice(Math.max(0, LEVEL_ONE_SIZE - 2), LEVEL_ONE_SIZE + 2).map((m) => {
    const inside = m.rank <= LEVEL_ONE_SIZE;
    // Inside: how far ahead of the first one out; outside: how far behind the last one in.
    const gap = Math.round(inside ? m.elo - firstOut.elo : lastIn.elo - m.elo);
    return {
      username: m.username,
      name: m.name,
      rank: m.rank,
      elo: Math.round(m.elo),
      inside,
      gap,
      wins: Math.max(1, Math.ceil(gap / EVEN_WIN_ELO)),
      // The level this standing would give, against the member's level now.
      move: inside && m.level !== 1 ? "up" : !inside && m.level === 1 ? "down" : null,
    };
  });
  return { size: LEVEL_ONE_SIZE, sessionsLeft, rows };
}

/** Each member's winning run at the end of their matches, and the club's longest run ever. */
function streaks(matches, ids) {
  let record = 0, holders = [];
  const current = {};
  for (const id of ids) {
    let run = 0, best = 0;
    for (const m of matches) {
      if (!plays(m, id)) continue;
      run = won(m, id) ? run + 1 : 0;
      best = Math.max(best, run);
    }
    current[id] = run;
    if (best > record) { record = best; holders = [id]; } else if (best === record && best > 0) holders.push(id);
  }
  return { current, record, holders };
}

/** Milestones and records within reach, nearest first. */
export function milestones(data) {
  const active = data.members.filter((m) => m.active);
  const everyone = data.members.map((m) => m.id);
  const out = [];
  const person = (m) => ({ username: m.username, name: m.name });

  // The club's longest winning run: who could equal or break it next.
  const runs = streaks(data.matches, everyone);
  for (const m of active) {
    const run = runs.current[m.id];
    if (run < 2 || !runs.record) continue;
    if (run === runs.record) out.push({ kind: "record", people: [person(m)], left: 1, text: `Đang thắng ${run} trận liên tiếp, bằng kỷ lục CLB. Thắng thêm 1 trận là phá kỷ lục` });
    else if (run === runs.record - 1) out.push({ kind: "record", people: [person(m)], left: 1, text: `Đang thắng ${run} trận liên tiếp. Thắng thêm 1 trận là cân bằng kỷ lục CLB (${runs.record} trận)` });
  }

  for (const m of active) {
    const mine = data.matches.filter((x) => plays(x, m.id));
    const wins = mine.filter((x) => won(x, m.id)).length;
    const sessions = data.sessions.filter((s) => s.present.includes(m.id)).length;
    const nextMatches = nextOf(MATCH_MILESTONES, mine.length);
    if (nextMatches && nextMatches - mine.length <= NEAR_MATCHES) out.push({ kind: "matches", people: [person(m)], left: nextMatches - mine.length, text: `Còn ${nextMatches - mine.length} trận nữa là chạm mốc ${nextMatches} trận` });
    const nextWins = nextOf(WIN_MILESTONES, wins);
    if (nextWins && nextWins - wins <= NEAR_WINS) out.push({ kind: "wins", people: [person(m)], left: nextWins - wins, text: `Còn ${nextWins - wins} trận thắng nữa là cán mốc ${nextWins} trận thắng` });
    const nextSessions = nextOf(SESSION_MILESTONES, sessions);
    if (nextSessions && nextSessions - sessions === 1) out.push({ kind: "sessions", people: [person(m)], left: 1, text: `Buổi tới là buổi thứ ${nextSessions} ra sân cùng CLB` });
    const nextElo = Math.floor(m.elo / 100) * 100 + 100;
    if (nextElo - m.elo <= NEAR_ELO && nextElo - m.elo > 0) out.push({ kind: "elo", people: [person(m)], left: Math.ceil(nextElo - m.elo), text: `Còn ${Math.ceil(nextElo - m.elo)} ELO nữa là vượt mốc ${nextElo}` });
  }

  const clubNext = nextOf(CLUB_MATCH_MILESTONES, data.matches.length);
  if (clubNext && clubNext - data.matches.length <= NEAR_CLUB_MATCHES) out.push({ kind: "club", people: [], left: clubNext - data.matches.length, text: `Cả CLB còn ${clubNext - data.matches.length} trận nữa là cán mốc ${clubNext} trận` });

  // Records first, then by how little is left.
  const order = { record: 0, club: 1, matches: 2, wins: 3, elo: 4, sessions: 5 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || x.left - y.left).slice(0, 8);
}

/** Who holds each badge given the data, as the Hall shows it. */
function holdersOf(data, eloNow) {
  const members = data.members.filter((m) => m.active);
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const byMember = computeBadges(data, { names, eloNow });
  return Object.fromEntries(BADGES.map((badge) => [badge.id, badgeHolders(members, byMember, badge.id)]));
}

/** The badges whose holders changed with the latest session: who took them and who lost them. */
export function badgeChanges(data) {
  const last = data.sessions.at(-1);
  if (!last || data.sessions.length < 2) return { date: last?.date ?? null, changes: [] };
  const before = {
    ...data,
    matches: data.matches.filter((m) => m.date < last.date),
    sessions: data.sessions.filter((s) => s.date < last.date),
    eloBySession: data.eloBySession.filter((e) => e.date < last.date),
  };
  const eloNow = Object.fromEntries(data.members.map((m) => [m.id, m.elo]));
  const eloThen = { ...eloNow, ...(before.eloBySession.at(-1)?.r ?? {}) };
  const now = holdersOf(data, eloNow), then = holdersOf(before, eloThen);
  const changes = [];
  for (const badge of BADGES) {
    const was = new Set(then[badge.id].map((h) => h.username));
    const is = new Set(now[badge.id].map((h) => h.username));
    const gained = now[badge.id].filter((h) => !was.has(h.username));
    const lost = then[badge.id].filter((h) => !is.has(h.username));
    if (!gained.length && !lost.length) continue;
    changes.push({
      id: badge.id,
      name: badge.name,
      gained: gained.map(({ username, name, detail }) => ({ username, name, detail })),
      lost: lost.map(({ username, name }) => ({ username, name })),
    });
  }
  return { date: last.date, changes };
}

/** The latest session in numbers. */
export function sessionNumbers(data) {
  const last = data.sessions.at(-1);
  if (!last) return null;
  const matches = data.matches.filter((m) => m.date === last.date);
  if (!matches.length) return null;
  const nameOf = (id) => data.members.find((m) => m.id === id)?.name ?? "?";
  const points = matches.reduce((sum, m) => sum + m.sa + m.sb, 0);
  const deuces = matches.filter((m) => Math.max(m.sa, m.sb) > 21).length;
  const widest = [...matches].sort((x, y) => Math.abs(y.sa - y.sb) - Math.abs(x.sa - x.sb) || x.no - y.no)[0];
  const widestWinners = widest.sa > widest.sb ? widest.a : widest.b;
  const highest = [...matches].sort((x, y) => (y.sa + y.sb) - (x.sa + x.sb) || x.no - y.no)[0];
  // Points each player won over the session (their side's points in every match they played).
  const scored = new Map();
  for (const m of matches) {
    for (const id of m.a) scored.set(id, (scored.get(id) ?? 0) + m.sa);
    for (const id of m.b) scored.set(id, (scored.get(id) ?? 0) + m.sb);
  }
  const topPoints = Math.max(0, ...scored.values());
  const topScorers = [...scored.entries()].filter(([, n]) => n === topPoints).map(([id]) => ({ username: data.members.find((m) => m.id === id)?.username ?? id, name: nameOf(id) }));
  return {
    date: last.date,
    matches: matches.length,
    players: last.present.length,
    points,
    average: Math.round((points / matches.length) * 10) / 10,
    deuces,
    widest: { no: widest.no, score: `${Math.max(widest.sa, widest.sb)}-${Math.min(widest.sa, widest.sb)}`, winners: widestWinners.map(nameOf).join(" + ") },
    longest: { no: highest.no, points: highest.sa + highest.sb, score: `${Math.max(highest.sa, highest.sb)}-${Math.min(highest.sa, highest.sb)}` },
    topScorers: topPoints ? { people: topScorers, points: topPoints } : null,
  };
}

/**
 * The next anniversaries: members' joining days and the club's first session coming round (6 months, then every
 * year). Those within the next week (or the last two days) when there are any; otherwise the nearest day ahead.
 * Grouped by day: { date, inDays, label, club, people }.
 */
export function anniversaries(data, today) {
  const t = dayNumber(today);
  const found = [];
  const consider = (start, who) => {
    if (!start) return;
    const [y, mo, d] = start.split("-").map(Number);
    for (let months = 6; months <= 12 * 30; months += months < 12 ? 6 : 12) {
      const date = new Date(Date.UTC(y, mo - 1 + months, 1));
      // The same day of the month, or the month's last day when it has fewer days.
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      date.setUTCDate(Math.min(d, last));
      const key = date.toISOString().slice(0, 10);
      const offset = dayNumber(key) - t;
      if (offset < -ANNIVERSARY_AFTER) continue;
      found.push({ ...who, date: key, months, inDays: offset });
      break;
    }
  };
  for (const m of data.members.filter((x) => x.active)) consider(m.joinedOn, { person: { username: m.username, name: m.name } });
  consider(data.sessions[0]?.date, { club: true });
  if (!found.length) return [];
  const soon = found.filter((f) => f.inDays <= ANNIVERSARY_BEFORE);
  const nearest = Math.min(...found.map((f) => f.inDays));
  const shown = soon.length ? soon : found.filter((f) => f.inDays === nearest);
  const days = new Map();
  for (const f of shown) {
    const key = `${f.date}|${f.months}`;
    const day = days.get(key) ?? { date: f.date, inDays: f.inDays, months: f.months, label: f.months % 12 === 0 ? `Tròn ${f.months / 12} năm` : "Tròn nửa năm", club: false, people: [] };
    if (f.club) day.club = true;
    if (f.person) day.people.push(f.person);
    days.set(key, day);
  }
  return [...days.values()].sort((x, y) => x.inDays - y.inDays);
}

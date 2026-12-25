import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUB_REPLY_HEADINGS } from "@/lib/ai-voice";
import { isDrawSlotValid } from "@/lib/draw-reassign";
import { ELO_SCALE } from "@/lib/elo/constants";
import { matchInsightFacts } from "@/lib/match-insight";
import { findScheduleScenario } from "@/lib/schedule-scenarios";
import { homeSessionDateKey, normalizeSessionDateKey, rescheduledOriginalDateKey } from "@/lib/session-dates";
import { loadStatsPayload } from "@/lib/stats-server";
import { pickByName } from "@/lib/zalo-command";
import { eloChange } from "@/lib/stats";
import { extractZaloPeriod, zaloDayKey } from "@/lib/zalo-period";
import { clubNameFromZaloAlias } from "@/lib/zalo";

export async function zaloEloReply(admin: SupabaseClient, subject?: string, selfName?: string) {
  const data = await loadStatsPayload(admin);
  const standings = data.members.filter(({ active }) => active)
    .sort((a, b) => b.elo - a.elo || a.name.localeCompare(b.name, "vi"));
  if (!standings.length) return "App chưa có dữ liệu ELO.";
  if (!subject) {
    return [CLUB_REPLY_HEADINGS.elo, ...standings.map((member, index) =>
      `${index + 1}. ${member.name} · ELO ${Math.round(member.elo).toLocaleString("vi-VN")}`)].join("\n");
  }
  const self = /^(?:toi|minh|em|tui|to|tao)$/.test(subject);
  const name = self ? selfName : clubNameFromZaloAlias(subject) ?? subject;
  if (!name) return "Mình chưa nhận diện được bạn. Bạn hỏi bằng tên trong app nhé.";
  const matches = pickByName(standings, name);
  if (matches.length !== 1) return matches.length ? "Có nhiều hồ sơ khớp tên đó. Bạn gửi tên đầy đủ trong app nhé." : "Mình chưa tìm thấy thành viên đó.";
  const [member] = matches;
  const index = standings.indexOf(member);
  const format = (n: number) => Math.round(n).toLocaleString("vi-VN");
  const change = Math.round(eloChange(data.eloBySession, member.id, member.elo));
  const above = standings[index - 1];
  return [
    `${member.name} hiện có ELO ${format(member.elo)} · Level ${member.level}, đứng thứ ${index + 1}/${standings.length} CLB.`,
    change ? `${change > 0 ? "Tăng" : "Giảm"} ${format(Math.abs(change))} điểm sau 4 buổi gần nhất.` : "Giữ nguyên so với 4 buổi trước.",
    above ? `Cách ${above.name} ngay trên ${format(above.elo - member.elo)} điểm.` : "Đang đứng đầu bảng ELO.",
  ].join(" ");
}

export type ZaloPeriod = NonNullable<ReturnType<typeof extractZaloPeriod>["period"]>;
export const zaloToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

export function zaloSessionDay(period?: ZaloPeriod) {
  if (period?.unit === "day") {
    const date = zaloDayKey(period, zaloToday());
    return date && normalizeSessionDateKey(date);
  }
  if (period && period.unit !== "week") return null;
  const now = new Date(`${zaloToday()}T12:00:00`);
  now.setDate(now.getDate() + 7 * (period?.offset ?? 0));
  return homeSessionDateKey(now);
}

/** This day's session, its schedule (the same one the app shows) and who holds each number. */
async function sessionLineup(admin: SupabaseClient, date: string) {
  const original = rescheduledOriginalDateKey(date);
  const { data: sessions, error: sessionError } = await admin.from("play_sessions").select("id, session_date, status")
    .in("session_date", original ? [date, original] : [date]);
  if (sessionError) throw sessionError;
  const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
  if (!session || !["scheduled", "completed"].includes(session.status)) return { session: null } as const;
  const [{ data: attendances, error: attendanceError }, stats] = await Promise.all([
    admin.from("attendances")
      .select("member_id, drawn_number, level_at_time, profiles!attendances_member_id_fkey!inner(level)")
      .eq("session_id", session.id).eq("choice", "attending").eq("profiles.is_active", true),
    loadStatsPayload(admin),
  ]);
  if (attendanceError) throw attendanceError;
  const byId = new Map(stats.members.map((member) => [member.id, member]));
  const players = (attendances ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return { id: row.member_id, slot: row.drawn_number, level: Number(row.level_at_time ?? profile?.level) === 1 ? 1 as const : 2 as const };
  });
  const level1 = players.filter(({ level }) => level === 1).length;
  const scenario = findScheduleScenario(players.length, level1, date);
  const bySlot = new Map(players.flatMap(({ id, slot, level }) =>
    typeof slot === "number" && isDrawSlotValid(level, slot, level1, players.length - level1, players.length, date) ? [[slot, byId.get(id)] as const] : []));
  return { session, scenario, bySlot, byId, stats };
}

/** The players of match `matchNo` on this day, for a score an admin sent: everything the save needs, or why not. */
export async function zaloScoreTarget(admin: SupabaseClient, matchNo: number, when?: ZaloPeriod | string) {
  const date = typeof when === "string" ? when : zaloSessionDay(when);
  if (!date) return { error: "Bạn cho mình ngày của trận đó nhé." } as const;
  const label = `Trận ${matchNo} ngày ${date.split("-").reverse().join("/")}`;
  const lineup = await sessionLineup(admin, date);
  if (!lineup.session) return { error: `${label}: lịch thi đấu buổi này chưa được tạo nên chưa nhập được điểm.` } as const;
  const match = lineup.scenario?.matches[matchNo - 1];
  if (!lineup.scenario || !match) return { error: lineup.scenario ? `${label}: buổi này chỉ có ${lineup.scenario.matches.length} trận.` : `${label}: chưa xác định được đội hình.` } as const;
  const people = [...match.teamA, ...match.teamB].map((slot) => lineup.bySlot.get(slot));
  if (people.some((person) => !person)) return { error: `${label}: chưa đủ người bốc số cho trận này.` } as const;
  const [a1, a2, b1, b2] = people.map((person) => person!.name);
  return {
    label,
    sessionId: lineup.session.id as string,
    teams: `${a1} + ${a2}`,
    rivals: `${b1} + ${b2}`,
    save: { sessionId: lineup.session.id as string, matchNo, matchType: match.type, teamA: [...match.teamA] as number[], teamB: [...match.teamB] as number[], totalMatches: lineup.scenario.matches.length },
  } as const;
}

export async function zaloMatchReply(admin: SupabaseClient, matchNo: number, predict: boolean, period?: ZaloPeriod) {
  const date = zaloSessionDay(period);
  if (!date) return "Bạn cho mình ngày hoặc tuần của trận đó nhé, ví dụ «trận 4 tuần trước».";
  const label = `Trận ${matchNo} ngày ${date.split("-").reverse().join("/")}`;
  const lineup = await sessionLineup(admin, date);
  if (!lineup.session) return `${label}: app chưa mở lịch thi đấu cho buổi này.`;
  const { session, scenario, bySlot, byId } = lineup;

  const { data: saved, error: scoreError } = await admin.from("matches").select("team_a, team_b, score_a, score_b").eq("session_id", session.id).eq("match_no", matchNo).maybeSingle();
  if (scoreError) throw scoreError;
  if (saved && saved.score_a != null && saved.score_b != null) {
    const teamName = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? "Thành viên").join(" + ");
    return `${label}: ${teamName(saved.team_a)} ${saved.score_a}–${saved.score_b} ${teamName(saved.team_b)} (kết quả đã lưu).`;
  }

  const match = scenario?.matches[matchNo - 1];
  if (!match) return scenario ? `${label}: buổi này có ${scenario.matches.length} trận.` : `${label}: chưa đủ dữ liệu để xác định đội hình.`;
  const [a1, a2, b1, b2] = [...match.teamA, ...match.teamB].map((slot) => bySlot.get(slot));
  if (!a1 || !a2 || !b1 || !b2) return `${label}: chưa đủ dữ liệu để xác định đội hình.`;
  if (!predict) return `${label}: ${a1.name} + ${a2.name} gặp ${b1.name} + ${b2.name}. App chưa có tỷ số đã lưu.`;

  const facts = await matchInsightFacts(admin, { sessionId: session.id, matchNo, a: [a1.username, a2.username], b: [b1.username, b2.username] });
  if (!facts) return `${label}: chưa đủ dữ liệu ELO để dự đoán.`;
  return [
    CLUB_REPLY_HEADINGS.prediction(label),
    `${facts.teamA.names.join(" + ")}: ${facts.teamA.chance}%`,
    `${facts.teamB.names.join(" + ")}: ${facts.teamB.chance}%`,
    "Đây là xác suất ước tính, kết quả sẽ có sau khi nhập tỷ số.",
  ].join("\n");
}

/** The matches of this week's schedule, with their players and any saved score. Null when there is no schedule yet. */
async function weekMatches(admin: SupabaseClient) {
  const date = zaloSessionDay();
  return date ? sessionMatches(admin, date) : null;
}

/** A session's schedule by match, with the names and any saved score; `matches` is null before the schedule exists. */
export async function sessionMatches(admin: SupabaseClient, date: string) {
  const lineup = await sessionLineup(admin, date);
  if (!lineup.session || !lineup.scenario) return { date, matches: null };
  const { data: saved, error } = await admin.from("matches").select("match_no, score_a, score_b").eq("session_id", lineup.session.id);
  if (error) throw error;
  const scores = new Map((saved ?? []).filter((row) => row.score_a != null && row.score_b != null).map((row) => [row.match_no, `${row.score_a}–${row.score_b}`]));
  const matches = lineup.scenario.matches.map((match, index) => {
    const name = (slot: number) => lineup.bySlot.get(slot)?.name ?? `số ${slot}`;
    // The first team's chance by ELO (as in «soi kèo»), when all four players are known.
    const players = [...match.teamA, ...match.teamB].map((slot) => lineup.bySlot.get(slot));
    const elo = (team: typeof players) => team.reduce((sum, player) => sum + (player?.elo ?? 0), 0) / team.length;
    const chanceA = players.every(Boolean) ? 1 / (1 + 10 ** ((elo(players.slice(2)) - elo(players.slice(0, 2))) / ELO_SCALE)) : null;
    return { no: index + 1, a: match.teamA.map(name), b: match.teamB.map(name), score: scores.get(index + 1), chanceA };
  });
  return { date, matches };
}

const dayLabel = (date: string) => date.split("-").reverse().join("/");

/** «Lịch thi đấu tuần này»: every match of that session, with its score once saved; the day alone before the schedule. */
export async function zaloScheduleReply(admin: SupabaseClient, date: string | null) {
  if (!date) return "Bạn muốn xem lịch thi đấu của buổi nào?";
  const { matches } = await sessionMatches(admin, date);
  if (!matches) return `Buổi ${dayLabel(date)} chưa có lịch thi đấu. Lịch có sau khi mọi người chọn số và admin tạo lịch.`;
  return [`Lịch thi đấu buổi ${dayLabel(date)} (${matches.length} trận):`,
    ...matches.map((match) => `${match.no}. ${match.a.join(" + ")} vs ${match.b.join(" + ")}${match.score ? ` · ${match.score}` : ""}`)].join("\n");
}

/** "Tôi đánh trận nào?" / "Quý đánh với ai?": that member's matches in this week's schedule. */
export async function zaloMemberMatches(admin: SupabaseClient, name: string | null | undefined) {
  if (!name) return "Mình chưa biết bạn là ai trong app. Kết nối Zalo trong app (bấm avatar → Zalo) hoặc hỏi kèm tên nhé.";
  const week = await weekMatches(admin);
  if (!week) return "Mình chưa xác định được buổi chơi tuần này.";
  if (!week.matches) return `Buổi ${dayLabel(week.date)} chưa có lịch thi đấu.`;
  const everyone = [...new Set(week.matches.flatMap((match) => [...match.a, ...match.b]))].map((full) => ({ name: full }));
  const [member, other] = pickByName(everyone, name);
  if (!member || other) return `Trong lịch buổi ${dayLabel(week.date)} không có ai tên ${name}.`;
  const own = week.matches.filter((match) => match.a.includes(member.name) || match.b.includes(member.name));
  return [
    `${member.name} đánh ${own.length} trận buổi ${dayLabel(week.date)}:`,
    ...own.map((match) => {
      const onA = match.a.includes(member.name);
      const partner = (onA ? match.a : match.b).find((x) => x !== member.name);
      const rivals = (onA ? match.b : match.a).join(" + ");
      return `• Trận ${match.no}: cặp với ${partner}, gặp ${rivals}${match.score ? ` (đã có tỉ số ${match.score})` : ""}`;
    }),
  ].join("\n");
}

type WeekMatch = NonNullable<Awaited<ReturnType<typeof sessionMatches>>["matches"]>[number];

/** «Khả năng anh Mạnh đạt 4 điểm»: each player's chance of winning every one of their matches, saved scores counted
 *  as they are and the rest by the ELO forecast. Empty when a forecast is missing. */
export function sweepLine(matches: WeekMatch[]) {
  const chance = new Map<string, number>();
  for (const match of matches) {
    const [sa, sb] = match.score ? match.score.split("–").map(Number) : [];
    const winA = match.score ? (sa > sb ? 1 : 0) : match.chanceA;
    if (winA === null) return "";
    for (const name of match.a) chance.set(name, (chance.get(name) ?? 1) * winA);
    for (const name of match.b) chance.set(name, (chance.get(name) ?? 1) * (1 - winA));
  }
  const rows = [...chance].sort((x, y) => y[1] - x[1]).map(([name, value]) => `${name} ${value >= 0.995 ? 100 : value < 0.005 && value > 0 ? "<1" : Math.round(value * 100)}%`);
  return rows.length ? `Khả năng thắng trọn tất cả các trận của mình buổi này (= đạt điểm tối đa, theo ELO và tỉ số đã có): ${rows.join(", ")}.` : "";
}

/** This week's schedule as plain lines, for the AI's free answers: each match with its score, or its ELO forecast. */
export async function zaloWeekScheduleText(admin: SupabaseClient, asker?: string | null) {
  const week = await weekMatches(admin).catch(() => null);
  if (!week) return "";
  if (!week.matches) return `Lịch thi đấu buổi ${dayLabel(week.date)}: chưa tạo.`;
  const percent = (chance: number) => `${Math.round(chance * 100)}%`;
  const own = asker ? week.matches.filter((match) => [...match.a, ...match.b].includes(asker)).map(({ no }) => no) : [];
  return [`Lịch thi đấu buổi ${dayLabel(week.date)} (${week.matches.length} trận; đội trước – đội sau; khả năng thắng dự đoán theo ELO như mục «soi kèo» của app):`,
    ...week.matches.map((match) => `Trận ${match.no}: ${match.a.join(" + ")} gặp ${match.b.join(" + ")}${match.score ? `, tỉ số ${match.score}`
      : `, chưa có tỉ số${match.chanceA !== null ? `; dự đoán ${match.a.join(" + ")} ${percent(match.chanceA)} – ${match.b.join(" + ")} ${percent(1 - match.chanceA)}` : ""}`}`),
    sweepLine(week.matches),
    asker ? (own.length ? `${asker} (người hỏi) đánh các trận: ${own.join(", ")}.` : `${asker} (người hỏi) không có trận nào trong lịch này.`) : ""].filter(Boolean).join("\n");
}

type PreviewMatch = { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number };

/** The morning post of a session day: the matches, the closest and the most one-sided one by ELO, the winning and
 *  losing runs of the day's players, and who plays the most. Null when the session has no schedule. */
export async function matchdayPreview(admin: SupabaseClient, date: string) {
  const lineup = await sessionLineup(admin, date);
  if (!lineup.session || !lineup.scenario) return null;
  const { scenario, bySlot, stats } = lineup;
  const percent = (chance: number) => `${Math.round(chance * 100)}%`;
  const games = scenario.matches.flatMap((match, index) => {
    const a = match.teamA.map((slot) => bySlot.get(slot));
    const b = match.teamB.map((slot) => bySlot.get(slot));
    if ([...a, ...b].some((player) => !player)) return [];
    const elo = (team: typeof a) => team.reduce((sum, player) => sum + player!.elo, 0) / team.length;
    const chanceA = 1 / (1 + 10 ** ((elo(b) - elo(a)) / ELO_SCALE));
    return [{ no: index + 1, a: a.map((player) => player!), b: b.map((player) => player!), chanceA }];
  });
  if (!games.length) return null;
  const line = (game: (typeof games)[number]) =>
    `Trận ${game.no} · ${game.a.map(({ name }) => name).join(" + ")} gặp ${game.b.map(({ name }) => name).join(" + ")} (${percent(game.chanceA)} – ${percent(1 - game.chanceA)})`;
  const closest = [...games].sort((x, y) => Math.abs(x.chanceA - 0.5) - Math.abs(y.chanceA - 0.5))[0];
  const oneSided = [...games].sort((x, y) => Math.abs(y.chanceA - 0.5) - Math.abs(x.chanceA - 0.5))[0];

  // Runs: each of today's players' results so far, oldest first; three or more in a row is worth a mention.
  const players = new Map(games.flatMap((game) => [...game.a, ...game.b]).map((player) => [player.id, player]));
  const history = ([...(stats.matches as PreviewMatch[])]).sort((x, y) => x.date.localeCompare(y.date) || x.no - y.no);
  const runs = [...players.values()].flatMap((player) => {
    const results = history.filter((m) => m.a.includes(player.id) || m.b.includes(player.id))
      .map((m) => (m.a.includes(player.id) ? m.sa > m.sb : m.sb > m.sa));
    const last = results.at(-1);
    if (last === undefined) return [];
    let length = 0;
    while (length < results.length && results[results.length - 1 - length] === last) length += 1;
    return length >= 3 ? [{ name: player.name, won: last, length }] : [];
  }).sort((x, y) => y.length - x.length);

  const count = new Map<string, number>();
  for (const game of games) for (const player of [...game.a, ...game.b]) count.set(player.name, (count.get(player.name) ?? 0) + 1);
  const most = Math.max(...count.values());
  const busiest = [...count].filter(([, n]) => n === most).map(([name]) => name);
  const day = `${date.slice(8, 10)}/${date.slice(5, 7)}`;

  return [
    `Hôm nay ${day} có ${games.length} trận, ${players.size} người ra sân.`,
    `Trận cân nhất: ${line(closest)}.`,
    closest !== oneSided ? `Trận chênh nhất: ${line(oneSided)}; cửa dưới mà thắng thì được cộng nhiều ELO.` : "",
    runs.length ? `Đang có chuỗi: ${runs.map((run) => `${run.name} ${run.won ? "thắng" : "thua"} ${run.length} trận liền`).join(", ")}.` : "",
    busiest.length < count.size ? `Đánh nhiều nhất: ${busiest.join(", ")} (${most} trận).` : "",
    "Hỏi bot «soi kèo trận N» để xem chi tiết từng trận. Chúc anh em đánh vui!",
  ].filter(Boolean).join("\n");
}

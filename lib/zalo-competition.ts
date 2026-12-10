import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUB_REPLY_HEADINGS } from "@/lib/ai-voice";
import { isDrawSlotValid } from "@/lib/draw-reassign";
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
    return [CLUB_REPLY_HEADINGS.elo, ...standings.slice(0, 5).map((member, index) =>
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
  return { session, scenario, bySlot, byId };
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
    return { no: index + 1, a: match.teamA.map(name), b: match.teamB.map(name), score: scores.get(index + 1) };
  });
  return { date, matches };
}

const dayLabel = (date: string) => date.split("-").reverse().join("/");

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

/** This week's schedule as plain lines, for the AI's free answers. */
export async function zaloWeekScheduleText(admin: SupabaseClient) {
  const week = await weekMatches(admin).catch(() => null);
  if (!week) return "";
  if (!week.matches) return `Lịch thi đấu buổi ${dayLabel(week.date)}: chưa tạo.`;
  return [`Lịch thi đấu buổi ${dayLabel(week.date)} (${week.matches.length} trận; đội trước – đội sau):`,
    ...week.matches.map((match) => `Trận ${match.no}: ${match.a.join(" + ")} gặp ${match.b.join(" + ")}${match.score ? `, tỉ số ${match.score}` : ", chưa có tỉ số"}`)].join("\n");
}

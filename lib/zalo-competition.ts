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

export async function zaloMatchReply(admin: SupabaseClient, matchNo: number, predict: boolean, period?: ZaloPeriod) {
  const date = zaloSessionDay(period);
  if (!date) return "Bạn cho mình ngày hoặc tuần của trận đó nhé, ví dụ «trận 4 tuần trước».";
  const original = rescheduledOriginalDateKey(date);
  const { data: sessions, error: sessionError } = await admin.from("play_sessions").select("id, session_date, status")
    .in("session_date", original ? [date, original] : [date]);
  if (sessionError) throw sessionError;
  const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
  const label = `Trận ${matchNo} ngày ${date.split("-").reverse().join("/")}`;
  if (!session || !["scheduled", "completed"].includes(session.status)) {
    return `${label}: app chưa mở lịch thi đấu cho buổi này.`;
  }

  const [{ data: saved, error: scoreError }, stats] = await Promise.all([
    admin.from("matches").select("team_a, team_b, score_a, score_b").eq("session_id", session.id).eq("match_no", matchNo).maybeSingle(),
    loadStatsPayload(admin),
  ]);
  if (scoreError) throw scoreError;
  const byId = new Map(stats.members.map((member) => [member.id, member]));
  if (saved && saved.score_a != null && saved.score_b != null) {
    const teamName = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? "Thành viên").join(" + ");
    return `${label}: ${teamName(saved.team_a)} ${saved.score_a}–${saved.score_b} ${teamName(saved.team_b)} (kết quả đã lưu).`;
  }

  const { data: attendances, error: attendanceError } = await admin.from("attendances")
    .select("member_id, drawn_number, level_at_time, profiles!attendances_member_id_fkey!inner(level)")
    .eq("session_id", session.id).eq("choice", "attending").eq("profiles.is_active", true);
  if (attendanceError) throw attendanceError;
  const players = (attendances ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return { id: row.member_id, slot: row.drawn_number, level: Number(row.level_at_time ?? profile?.level) === 1 ? 1 as const : 2 as const };
  });
  const level1 = players.filter(({ level }) => level === 1).length;
  const scenario = findScheduleScenario(players.length, level1, date);
  const match = scenario?.matches[matchNo - 1];
  if (!match) return scenario ? `${label}: buổi này có ${scenario.matches.length} trận.` : `${label}: chưa đủ dữ liệu để xác định đội hình.`;
  const bySlot = new Map(players.flatMap(({ id, slot, level }) =>
    typeof slot === "number" && isDrawSlotValid(level, slot, level1, players.length - level1, players.length, date) ? [[slot, byId.get(id)] as const] : []));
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

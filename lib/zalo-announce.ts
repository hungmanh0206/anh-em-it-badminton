// What the bot posts in the club's Zalo group (ZALO_GROUP_ID) without being asked:
//   • straight away, when a step of the session happens (in the app or through the bot): the draw opens, the schedule is
//     created, the last score of the session is in, the month is closed;
//   • the moment the last member answers the check-in: with enough going, the bot opens the draw itself;
//   • every morning at about 9:00 (GET /api/zalo/reminder, Vercel Cron), from Wednesday to the session day: who still has
//     to check in or draw a number, or the admin's next step; on the session day with a schedule, the day's preview;
//     and a closable month that is still open.
// The results of a session come with where the month's title race stands.
// Announcements only go out for the session in progress (its week, up to the day after it), so trying the app's test
// flow on another day does not post in the group. A failed post is logged and never fails the action itself.
import type { SupabaseClient } from "@supabase/supabase-js";
import { finalSessionKey, monthCloseCheck } from "@/lib/month-close-server";
import { openSessionDraw } from "@/lib/session-draw-open-server";
import { dateFromKey, dateKey, isCheckinWindowOpenForDate, normalizeSessionDateKey, openMoveDaysFor, rescheduledOriginalDateKey, sessionTimeFor, sessionWeekdayLabel, targetSessionDateKey } from "@/lib/session-dates";
import { zaloApi } from "@/lib/zalo";
import { monthRace } from "@/lib/month-race-server";
import { venueMoved } from "@/lib/venue";
import { comingSessionKey, sessionVenue, venueReminderLine } from "@/lib/venue-server";
import { matchdayPreview, sessionMatches } from "@/lib/zalo-competition";

const MIN_PLAYERS = 5;
const vietnamNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));

/** Too few coming: move the session again (as many times as it takes) or cancel the week, once no day is left. */
const shortfallNext = (date: string) => {
  const movedFrom = rescheduledOriginalDateKey(date);
  const moved = Boolean(movedFrom);
  return openMoveDaysFor(movedFrom ?? date, vietnamNow()).length
    ? `Admin / Sub-admin: ae chốt được ngày khác thì ${moved ? "dời tiếp" : "dời buổi"} (trong app, hoặc nhắc bot «dời buổi sang …»), không thì «hủy buổi tuần này».`
    : "Tuần này hết ngày để dời: Admin / Sub-admin hủy buổi (trong app, hoặc nhắc bot «hủy buổi tuần này») để báo ae nghỉ.";
};
const dayLabel = (date: string) => `${sessionWeekdayLabel(dateFromKey(date))} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
const addDays = (date: string, days: number) => {
  const day = dateFromKey(date);
  day.setDate(day.getDate() + days);
  return dateKey(day);
};
const cleanName = (name: unknown) => String(name || "Thành viên").replace(/\s+/g, " ").trim();
const byName = (a: string, b: string) => a.localeCompare(b, "vi");
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0");

/** Posts `text` in the club's group. False when there is no group or Zalo refused (logged). */
export async function postToClubGroup(text: string) {
  const chatId = process.env.ZALO_GROUP_ID?.trim();
  if (!chatId || !process.env.ZALO_BOT_TOKEN?.trim()) return false;
  try {
    await zaloApi("sendMessage", { chat_id: chatId, text: text.slice(0, 2000) });
    return true;
  } catch (error) {
    console.error("Zalo group post failed", error instanceof Error ? error.message : error);
    return false;
  }
}

/** True while `sessionDate` is the session in progress: from its check-in week up to the day after it (score fixes). */
function isLiveSession(sessionDate: string) {
  const today = dateKey(vietnamNow());
  return today >= addDays(sessionDate, -4) && today <= addDays(sessionDate, 1);
}

async function sessionDate(admin: SupabaseClient, sessionId: string) {
  const { data, error } = await admin.from("play_sessions").select("session_date").eq("id", sessionId).maybeSingle();
  if (error) throw error;
  return data?.session_date as string | undefined;
}

type AttendanceRow = { choice: string; drawn_number: number | null; profiles: { full_name?: string | null; is_active?: boolean | null } | { full_name?: string | null; is_active?: boolean | null }[] | null };

async function attendance(admin: SupabaseClient, sessionId: string) {
  const { data, error } = await admin.from("attendances")
    .select("choice, drawn_number, profiles!attendances_member_id_fkey!inner(full_name, is_active)")
    .eq("session_id", sessionId);
  if (error) throw error;
  return ((data ?? []) as AttendanceRow[])
    .map((row) => ({ ...row, profile: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles }))
    .filter((row) => row.profile?.is_active)
    .map((row) => ({ name: cleanName(row.profile?.full_name), choice: row.choice, number: typeof row.drawn_number === "number" ? row.drawn_number : null }));
}

const names = (list: { name: string }[]) => list.map(({ name }) => name).sort(byName).join(", ");

/** A member answered the check-in: when nobody active is left to answer and enough are going, the bot presses
 *  «Xác nhận điểm danh & mở chọn số» itself and tells the group; drawing stays each member's own (the app's wheel or
 *  «bốc số» to the bot), unless an admin asks the bot «bốc số cho mọi người». */
export async function announceCheckinComplete(admin: SupabaseClient, sessionId: string) {
  const { data: session, error } = await admin.from("play_sessions").select("session_date, status").eq("id", sessionId).maybeSingle();
  if (error) throw error;
  if (!session || session.status !== "draft" || !isLiveSession(session.session_date)) return;
  const rows = await attendance(admin, sessionId);
  if (!rows.length || rows.some(({ choice }) => choice === "pending")) return;
  const going = rows.filter(({ choice }) => choice === "attending");
  const absent = rows.filter(({ choice }) => choice === "absent");
  const answered = `Cả ${rows.length} thành viên đã điểm danh buổi ${dayLabel(session.session_date)}: ${going.length} người đi${absent.length ? `, ${absent.length} người vắng (${names(absent)})` : ""}.`;
  if (going.length < MIN_PLAYERS) {
    await postToClubGroup(`${answered}\nMới có ${going.length} người đi, cần ít nhất ${MIN_PLAYERS} người mới mở chọn số được.\n${shortfallNext(session.session_date)}`);
    return;
  }
  // Only the call that moved the session from "draft" posts (two last answers at once open it once).
  const { opened } = await openSessionDraw(admin, sessionId);
  if (!opened) return;
  await postToClubGroup([
    answered,
    `Bot đã xác nhận điểm danh và mở chọn số: ${names(going)}.`,
    "Mọi người vào app tự quay số, hoặc nhắc bot «bốc số». Admin / Sub-admin nhắc bot «bốc số cho mọi người» để bốc luôn cho cả nhóm.",
  ].join("\n"));
}

/** «Xác nhận điểm danh & mở chọn số» went through. */
export async function announceDrawOpened(admin: SupabaseClient, sessionId: string) {
  const date = await sessionDate(admin, sessionId);
  if (!date || !isLiveSession(date)) return;
  const going = (await attendance(admin, sessionId)).filter(({ choice }) => choice === "attending");
  await postToClubGroup([
    `Đã mở chọn số buổi ${dayLabel(date)} · ${going.length} người đi: ${names(going)}.`,
    "Mọi người vào app chọn số, hoặc nhắc bot «bốc số» để bot bốc giúp.",
  ].join("\n"));
}

/** «Tạo lịch thi đấu» went through: the schedule, match by match. */
export async function announceSchedule(admin: SupabaseClient, sessionId: string) {
  const date = await sessionDate(admin, sessionId);
  if (!date || !isLiveSession(date)) return;
  const { matches } = await sessionMatches(admin, date);
  if (!matches) return;
  await postToClubGroup([
    `Đã có lịch thi đấu buổi ${dayLabel(date)} (${matches.length} trận, đội trước – đội sau):`,
    ...matches.map((match) => `Trận ${match.no}: ${match.a.join(" + ")} gặp ${match.b.join(" + ")}`),
    "Hỏi bot «tôi đánh trận nào» để xem trận của mình.",
  ].join("\n"));
}

type AttendanceResync = { drawsReassigned?: boolean; scheduleCleared?: boolean; needsReset?: boolean; status?: string };

/** What a member's late change of answer (after the draw opened) did to the numbers and the schedule, for the group;
 *  null when it changed nothing there (the check-in was still open). */
export async function attendanceChangeText(admin: SupabaseClient, sessionId: string, name: string, attending: boolean, resync: AttendanceResync) {
  if (!resync.drawsReassigned && !resync.scheduleCleared && !resync.needsReset) return null;
  const date = await sessionDate(admin, sessionId);
  if (!date) return null;
  const rows = await attendance(admin, sessionId);
  const going = rows.filter(({ choice }) => choice === "attending");
  const head = `${name} ${attending ? "vừa điểm danh tham gia" : "vừa đổi điểm danh thành vắng"} buổi ${dayLabel(date)}, giờ có ${going.length} người đi.`;
  if (resync.needsReset) {
    const why = rows.some(({ choice }) => choice === "pending") ? "còn người chưa điểm danh"
      : going.length < MIN_PLAYERS ? `chưa đủ ${MIN_PLAYERS} người đi` : `chưa có mẫu lịch cho ${going.length} người`;
    return [head, `Số đã chọn${resync.scheduleCleared ? " và lịch thi đấu" : ""} được hủy vì ${why}. Khi đủ người, bot tự mở chọn số lại (hoặc Admin / Sub-admin nhắc bot «mở chọn số»).`].join("\n");
  }
  if (resync.status === "scheduled") {
    const { matches } = await sessionMatches(admin, date);
    return [
      `${head} Số được xếp lại và đây là lịch thi đấu mới:`,
      ...(matches ?? []).map((match) => `Trận ${match.no}: ${match.a.join(" + ")} gặp ${match.b.join(" + ")}`),
      "Hỏi bot «tôi đánh trận nào» để xem trận của mình.",
    ].join("\n");
  }
  const waiting = going.filter(({ number }) => number === null);
  return [
    `${head} ${resync.scheduleCleared ? "Lịch cũ đã hủy, số" : "Số"} được xếp lại theo số người mới.`,
    waiting.length ? `Còn ${waiting.length} người chưa có số: ${names(waiting)}. Vào app chọn số hoặc nhắc bot «bốc số».`
      : "Mọi người đã có số, Admin / Sub-admin tạo lịch lại được rồi (nhắc bot «tạo lịch»). Hỏi bot «tôi số mấy» để xem số mới.",
  ].join("\n");
}

/** A member changed their answer in the app after the draw opened: the group hears what happened to numbers and schedule. */
export async function announceAttendanceChange(admin: SupabaseClient, sessionId: string, name: string, attending: boolean, resync: AttendanceResync) {
  const date = await sessionDate(admin, sessionId);
  if (!date || !isLiveSession(date)) return;
  const text = await attendanceChangeText(admin, sessionId, name, attending, resync);
  if (text) await postToClubGroup(text);
}

type ScoredMatch = { id: string; team_a: string[] | null; team_b: string[] | null; score_a: number | null; score_b: number | null };

/** The last score of the session is in: each player's wins and losses that day, and the ELO it moved. */
export async function announceSessionResults(admin: SupabaseClient, sessionId: string) {
  const date = await sessionDate(admin, sessionId);
  if (!date || !isLiveSession(date)) return;
  const { data: rows, error } = await admin.from("matches").select("id, team_a, team_b, score_a, score_b").eq("session_id", sessionId);
  if (error) throw error;
  const matches = ((rows ?? []) as ScoredMatch[]).filter((match) => match.team_a?.length === 2 && match.team_b?.length === 2
    && typeof match.score_a === "number" && typeof match.score_b === "number" && match.score_a !== match.score_b);
  if (!matches.length) return;

  const record = new Map<string, { wins: number; losses: number; elo: number }>();
  const entry = (id: string) => record.get(id) ?? record.set(id, { wins: 0, losses: 0, elo: 0 }).get(id)!;
  for (const match of matches) {
    const aWon = match.score_a! > match.score_b!;
    for (const id of match.team_a!) entry(id)[aWon ? "wins" : "losses"] += 1;
    for (const id of match.team_b!) entry(id)[aWon ? "losses" : "wins"] += 1;
  }
  const ids = [...record.keys()];
  const [{ data: history }, { data: profiles, error: profileError }] = await Promise.all([
    admin.from("elo_history").select("member_id, elo_change").in("match_id", matches.map(({ id }) => id)),
    admin.from("profiles").select("id, full_name").in("id", ids),
  ]);
  if (profileError) throw profileError;
  for (const row of (history ?? []) as { member_id: string; elo_change: number | string }[]) {
    const player = record.get(row.member_id);
    if (player) player.elo += Number(row.elo_change) || 0;
  }
  const nameOf = new Map((profiles ?? []).map((row) => [row.id as string, cleanName(row.full_name)]));
  const withElo = Boolean(history?.length);
  const standings = ids.map((id) => ({ name: nameOf.get(id) ?? "Thành viên", ...record.get(id)!, elo: Math.round(record.get(id)!.elo) }))
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.elo - a.elo || byName(a.name, b.name));
  const best = standings.filter((player) => player.wins === standings[0].wins && player.losses === standings[0].losses);

  await postToClubGroup([
    `Buổi ${dayLabel(date)} đã nhập xong điểm ${matches.length} trận.`,
    `Thắng nhiều nhất: ${best.map(({ name }) => name).join(", ")} (${best[0].wins} thắng – ${best[0].losses} thua).`,
    withElo ? "Thắng – thua · ELO cả buổi:" : "Thắng – thua cả buổi:",
    ...standings.map((player, index) => `${index + 1}. ${player.name} ${player.wins}–${player.losses}${withElo ? ` · ${signed(player.elo)}` : ""}`),
    ...await raceLines(admin, date).catch((error) => {
      console.error("Zalo: title race lines failed", error);
      return [];
    }),
    "Nhận xét buổi chơi có trong app (mục Thi đấu) sau ít phút.",
  ].join("\n"));
}

/** Where the title race of the session's month stands: the leader and the gap, and the chances while sessions are left. */
async function raceLines(admin: SupabaseClient, sessionDay: string) {
  const race = await monthRace(admin);
  if (!race || race.month.slice(0, 7) !== sessionDay.slice(0, 7)) return [];
  const standings = [...race.rows].filter((row) => row.points > 0).sort((a, b) => b.points - a.points);
  if (!standings.length) return [];
  const monthNo = Number(race.month.slice(5, 7));
  const top = standings.filter((row) => row.points === standings[0].points);
  const next = standings.find((row) => row.points < standings[0].points);
  const lead = top.length > 1
    ? `${top.map(({ name }) => name).join(" và ")} cùng dẫn đầu với ${top[0].points} điểm`
    : `${top[0].name} dẫn đầu với ${top[0].points} điểm${next ? `, hơn ${next.name} ${top[0].points - next.points} điểm` : ""}`;
  if (!race.sessionsLeft) return [`BXH tháng ${monthNo} đã hết buổi: ${lead}. Chờ Admin chốt BXH.`];
  const contenders = race.rows.filter((row) => row.chance >= 1).sort((a, b) => b.chance - a.chance).slice(0, 3);
  return [
    `Cuộc đua tháng ${monthNo} (còn ${race.sessionsLeft} buổi): ${lead}.`,
    contenders.length ? `Khả năng vô địch: ${contenders.map((row) => `${row.name} ${row.chance.toLocaleString("vi-VN")}%`).join(" · ")}.` : "",
  ].filter(Boolean);
}

/** The admin closed `month`: the champion and the podium. */
export async function announceMonthClosed(admin: SupabaseClient, month: string) {
  const { data, error } = await admin.from("monthly_results")
    .select("total_points, point_diff, points_for, matches_played, profiles!monthly_results_member_id_fkey!inner(full_name, is_active)")
    .eq("month", month).gt("matches_played", 0);
  if (error) throw error;
  const rows = (data ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return { ...row, active: profile?.is_active !== false, name: cleanName(profile?.full_name) };
  }).filter(({ active }) => active)
    .sort((a, b) => b.total_points - a.total_points || b.point_diff - a.point_diff || b.points_for - a.points_for
      || a.matches_played - b.matches_played || byName(a.name, b.name));
  if (!rows.length) return;
  const [year, monthNo] = month.split("-").map(Number);
  await postToClubGroup([
    `Đã chốt BXH tháng ${monthNo}/${year}. Vô địch: ${rows[0].name} (${rows[0].total_points} điểm)!`,
    ...rows.slice(0, 3).map((row, index) => `${index + 1}. ${row.name} · ${row.total_points} điểm`),
    "Level tháng sau đã xếp lại theo ELO. Chúc mừng các anh em!",
  ].join("\n"));
}

type SessionVenue = Awaited<ReturnType<typeof sessionVenue>>;

/** Someone saved a court: tells the group when the coming session is now played somewhere else than `before`. */
export async function announceVenueChange(admin: SupabaseClient, before: SessionVenue) {
  const date = comingSessionKey();
  const now = await sessionVenue(admin, date);
  if (!before || !now || !venueMoved(before, now)) return;
  await postToClubGroup([
    `ĐỔI SÂN buổi ${dayLabel(date)}, ${sessionTimeFor(date)}:`,
    `• Sân: ${now.name}`,
    ...(now.courtText ? [`• Số sân: ${now.courtText}`] : []),
    `• Địa chỉ: ${now.address}`,
    `• Google Maps: ${now.link}`,
    before.name !== now.name ? `Không đánh ở ${before.name} nữa, cả nhà đừng đến nhầm nhé!`
      : before.address !== now.address ? "Cả nhà xem kỹ địa chỉ mới nhé!"
        : `Vẫn ở ${now.name}, chỉ đổi ${before.courtText ? `từ ${before.courtText} ` : ""}sang ${now.courtText || "sân khác"}, cả nhà ra đúng sân nhé!`,
  ].join("\n"));
}

/** The morning reminder: what the session in progress is waiting for, and a closable month still open. Returns what it posted. */
export async function dailyReminder(admin: SupabaseClient) {
  const now = vietnamNow();
  const today = dateKey(now);
  const posted: string[] = [];
  const post = async (key: string, text: string) => {
    if (await postToClubGroup(text)) posted.push(key);
  };

  // The coming session, every day check-in is open for it (Wednesday to the session day).
  const date = normalizeSessionDateKey(targetSessionDateKey(now));
  if (isCheckinWindowOpenForDate(now) && today <= date) {
    const originalDate = rescheduledOriginalDateKey(date);
    const { data: sessions, error } = await admin.from("play_sessions").select("id, session_date, status")
      .in("session_date", originalDate ? [date, originalDate] : [date]);
    if (error) throw error;
    const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
    const label = dayLabel(date);
    const venue = await venueReminderLine(admin, date);
    if (!session) {
      await post("checkin", `Điểm danh buổi ${label} đã mở. Vào app điểm danh, hoặc nhắc bot «điểm danh» / «không đi được».${venue}`);
    } else if (session.status === "draft") {
      const rows = await attendance(admin, session.id);
      const pending = rows.filter(({ choice }) => choice === "pending");
      const going = rows.filter(({ choice }) => choice === "attending");
      if (pending.length) {
        await post("checkin", [
          `Buổi ${label}: còn ${pending.length} người chưa điểm danh: ${names(pending)}.`,
          `Đã có ${going.length} người đi. Vào app điểm danh, hoặc nhắc bot «điểm danh» / «không đi được».`,
        ].join("\n") + venue);
      } else if (going.length >= MIN_PLAYERS) {
        // Everyone answered but the draw is still closed (the moment it should have opened went wrong): open it now.
        await announceCheckinComplete(admin, session.id);
      } else {
        await post("checkin", `Buổi ${label}: mọi người đã điểm danh nhưng mới có ${going.length} người đi, cần ít nhất ${MIN_PLAYERS} người để mở chọn số.\n${shortfallNext(date)}`);
      }
    } else if (today === date && session.status === "scheduled") {
      const preview = await matchdayPreview(admin, session.session_date);
      // The court must survive the 2000-character cut.
      if (preview) await post("matchday", preview.slice(0, 2000 - venue.length) + venue);
    } else if (session.status === "checked_in" || session.status === "drawn") {
      const going = (await attendance(admin, session.id)).filter(({ choice }) => choice === "attending");
      const waiting = going.filter(({ number }) => number === null);
      await post("draw", waiting.length
        ? `Buổi ${label}: còn ${waiting.length}/${going.length} người chưa chọn số: ${names(waiting)}. Vào app chọn số, hoặc nhắc bot «bốc số».`
        : `Buổi ${label}: cả ${going.length} người đã chọn số. Admin / Sub-admin tạo lịch thi đấu được rồi (trong app, hoặc nhắc bot «tạo lịch»).`);
    }
  }

  // The month whose last session is in, for the first three days after that session's score-fix day.
  const { data: latest, error: monthError } = await admin.from("monthly_results").select("month").order("month", { ascending: false }).limit(1).maybeSingle();
  if (monthError) throw monthError;
  const month = latest?.month as string | undefined;
  if (month) {
    const finalSession = finalSessionKey(month);
    if (today >= addDays(finalSession, 2) && today <= addDays(finalSession, 4) && (await monthCloseCheck(admin, month)).eligible) {
      const [year, monthNo] = month.split("-").map(Number);
      await post("close_month", `Buổi cuối tháng ${monthNo}/${year} đã nhập xong điểm. Admin chốt BXH tháng ${monthNo} được rồi (trong app, hoặc nhắc bot «chốt BXH»).`);
    }
  }
  return posted;
}

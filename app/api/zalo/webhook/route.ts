import { randomBytes, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { CLUB_REPLY_HEADINGS } from "@/lib/ai-voice";
import { aiEnabled, chatWithAI, type ChatTurn } from "@/lib/ai-writer";
import { askClub } from "@/lib/club-ask";
import { claimsAction } from "@/lib/zalo-guard";
import { routeZaloMessage } from "@/lib/zalo-ai";
import { CLUB_RULES } from "@/lib/club-rules";
import { zaloEloReply, zaloMatchReply, zaloMemberMatches, zaloScheduleReply, zaloScoreTarget, zaloSessionDay, zaloToday, zaloWeekScheduleText, type ZaloPeriod } from "@/lib/zalo-competition";
import { saveMatchScore } from "@/lib/match-score-server";
import { closeMonth, monthCloseCheck } from "@/lib/month-close-server";
import { deleteMatchResult } from "@/lib/match-result";
import { recalculateEloIfAvailable } from "@/lib/elo/server";
import { clearSessionRecap } from "@/lib/session-recap";
import { refreshAiAfterScores } from "@/lib/ai-refresh";
import { createSessionSchedule } from "@/lib/session-schedule-server";
import { openSessionDraw } from "@/lib/session-draw-open-server";
import { addLesson, draftCorrectionLesson, lessonsText } from "@/lib/zalo-lessons";
import { announceCheckinComplete, attendanceChangeText, postToClubGroup, announceMonthClosed, announceSchedule, announceSessionResults } from "@/lib/zalo-announce";
import { groupModelIntent, groupQuestionFeatures, normalizeZaloText, parseZaloCommand, selfIntroduction, taughtZaloName, parseZaloReadIntent, pickByName } from "@/lib/zalo-command";
import { drawForEveryone, drawMemberSlot } from "@/lib/draw-slot-server";
import { saveCheckin } from "@/lib/checkin-server";
import { monthRace } from "@/lib/month-race-server";
import { venueReply } from "@/lib/venue-server";
import { loadSessionChanges } from "@/lib/session-changes-server";
import { announceSessionChange, changeComingSession, parseSessionTime, type SessionChangeAction } from "@/lib/session-change-server";
import { dateFromKey, moveChoicesFor, normalizeSessionDateKey, rescheduledOriginalDateKey, sessionDayLabel, targetSessionDateKey } from "@/lib/session-dates";
import { ApiError, createSupabaseAdmin, effectiveMemberRole } from "@/lib/supabase-admin";
import { zaloMonthKey } from "@/lib/zalo-period";
import { clubNameFromZalo, clubNameFromZaloAlias, clubZaloAliases, hashZaloCode, zaloApi, zaloWebhookSecret } from "@/lib/zalo";

// A saved score brings the AI comments up to date afterwards, which can take a while (as in /api/match-result).
export const maxDuration = 300;

type ZaloEvent = {
  event_name?: string;
  message?: {
    date?: number;
    text?: string;
    from?: { id?: string; is_bot?: boolean; display_name?: string };
    chat?: { id?: string; chat_type?: string };
  };
};

async function currentAttendance(admin: ReturnType<typeof createSupabaseAdmin>) {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const date = normalizeSessionDateKey(targetSessionDateKey(now));
  const originalDate = rescheduledOriginalDateKey(date);
  const { data: sessions, error: sessionError } = await admin.from("play_sessions")
    .select("id, session_date, status").in("session_date", originalDate ? [date, originalDate] : [date]);
  if (sessionError) throw sessionError;
  const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
  const [profiles, attendances] = await Promise.all([
    admin.from("profiles").select("id, full_name, username").eq("is_active", true),
    session ? admin.from("attendances").select("member_id, choice").eq("session_id", session.id) : null,
  ]);
  if (profiles.error) throw profiles.error;
  if (attendances?.error) throw attendances.error;

  const choices = new Map((attendances?.data ?? []).map((row) => [row.member_id, row.choice]));
  const members = (profiles.data ?? []).map((profile) => ({
    name: String(profile.full_name || profile.username || "").replace(/\s+/g, " ").slice(0, 160),
    choice: choices.get(profile.id) ?? "pending",
  })).filter(({ name }) => name).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  return { date: date.split("-").reverse().join("/"), status: session?.status, members };
}

/** "Số của tôi là bao nhiêu" / "Quý bốc số mấy": the number drawn for this week's session (numbers are public in the app). */
async function drawnNumberReply(admin: ReturnType<typeof createSupabaseAdmin>, subject: string | null, selfName?: string | null) {
  const name = subject ? clubNameFromZaloAlias(subject) ?? subject : selfName;
  if (!name) return "Mình chưa biết bạn là ai trong app. Kết nối Zalo trong app (bấm avatar → Zalo) rồi hỏi lại nhé.";
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const date = normalizeSessionDateKey(targetSessionDateKey(now));
  const originalDate = rescheduledOriginalDateKey(date);
  const { data: sessions, error: sessionError } = await admin.from("play_sessions").select("id, session_date")
    .in("session_date", originalDate ? [date, originalDate] : [date]);
  if (sessionError) throw sessionError;
  const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
  if (!session) return "Buổi tuần này chưa mở chọn số.";
  const { data: rows, error } = await admin.from("attendances")
    .select("choice, drawn_number, profiles!attendances_member_id_fkey!inner(full_name, is_active)").eq("session_id", session.id);
  if (error) throw error;
  const wanted = normalizeZaloText(name);
  const matches = pickByName((rows ?? []).map((row) => ({ ...row, profile: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles }))
    .filter((row) => row.profile?.is_active && row.profile.full_name), wanted, (row) => row.profile!.full_name);
  if (matches.length !== 1) return subject ? "Mình chưa tìm thấy tên đó trong danh sách thành viên CLB." : "Mình chưa tìm thấy bạn trong buổi tuần này.";
  const [row] = matches;
  const who = row.profile!.full_name;
  if (row.choice !== "attending") return `${who} chưa xác nhận tham gia buổi ${date.split("-").reverse().join("/")} nên chưa có số.`;
  return typeof row.drawn_number === "number" ? `${who} đang giữ số ${row.drawn_number}.` : `${who} chưa bốc số. Nhắc tên bot và gõ «chọn số» để bốc nhé.`;
}

/** "Ai chưa chọn số?" / "danh sách số": this week's numbers among those who confirmed (numbers are public in the app). */
async function drawStatusReply(admin: ReturnType<typeof createSupabaseAdmin>, undrawnOnly: boolean) {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const date = normalizeSessionDateKey(targetSessionDateKey(now));
  const originalDate = rescheduledOriginalDateKey(date);
  const { data: sessions, error: sessionError } = await admin.from("play_sessions").select("id, session_date, status")
    .in("session_date", originalDate ? [date, originalDate] : [date]);
  if (sessionError) throw sessionError;
  const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
  const day = date.split("-").reverse().join("/");
  if (!session || !["checked_in", "drawn", "scheduled", "completed"].includes(String(session.status))) {
    return `Buổi ${day} chưa mở chọn số (admin cần xác nhận điểm danh trước).`;
  }
  const { data: rows, error } = await admin.from("attendances")
    .select("drawn_number, profiles!attendances_member_id_fkey!inner(full_name, is_active)").eq("session_id", session.id).eq("choice", "attending");
  if (error) throw error;
  const players = (rows ?? []).map((row) => ({ number: row.drawn_number as number | null, profile: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles }))
    .filter((row) => row.profile?.is_active && row.profile.full_name)
    .map((row) => ({ name: String(row.profile!.full_name).replace(/\s+/g, " "), number: typeof row.number === "number" ? row.number : null }));
  if (!players.length) return `Buổi ${day} chưa có ai xác nhận tham gia.`;
  const waiting = players.filter((player) => player.number === null).map((player) => player.name).sort((a, b) => a.localeCompare(b, "vi"));
  if (undrawnOnly) {
    return waiting.length
      ? `Buổi ${day}: còn ${waiting.length}/${players.length} người chưa chọn số:\n${waiting.map((name) => `• ${name}`).join("\n")}`
      : `Buổi ${day}: cả ${players.length} người đã chọn số xong.`;
  }
  const drawn = players.filter((player) => player.number !== null).sort((a, b) => a.number! - b.number!);
  return [
    `Số đã bốc buổi ${day} (${drawn.length}/${players.length} người):`,
    ...drawn.map((player) => `${player.number}. ${player.name}`),
    waiting.length ? `Chưa chọn số: ${waiting.join(", ")}.` : "",
  ].filter(Boolean).join("\n").slice(0, 2000);
}

async function attendanceList(admin: ReturnType<typeof createSupabaseAdmin>, pending: boolean) {
  const { date, members } = await currentAttendance(admin);
  const names = members.filter(({ choice }) => choice === (pending ? "pending" : "attending")).map(({ name }) => name);
  if (!names.length) return [pending ? "Tất cả thành viên đang hoạt động đã phản hồi." : "Buổi chơi tuần này chưa có ai xác nhận có mặt."];
  const status = pending ? "chưa phản hồi điểm danh" : "đã xác nhận có mặt";
  const messages = [`${CLUB_REPLY_HEADINGS.attendance(date)}\nCó ${names.length} thành viên ${status}:`];
  for (const name of names) {
    const last = messages.length - 1;
    if (messages[last].length + name.length + 3 > 2000) messages.push(`• ${name}`);
    else messages[last] += `\n• ${name}`;
  }
  return messages;
}

async function monthlyRankingRows(admin: ReturnType<typeof createSupabaseAdmin>, monthKey = `${zaloToday().slice(0, 7)}-01`) {
  const [year, month] = monthKey.split("-");
  const { data, error } = await admin.from("monthly_results")
    .select("total_points, point_diff, points_for, matches_played, profiles!monthly_results_member_id_fkey!inner(full_name)")
    .eq("month", monthKey).eq("profiles.is_active", true).gt("matches_played", 0);
  if (error) throw error;
  const rows = (data ?? []).map(({ profiles, ...row }) => {
    const profile = Array.isArray(profiles) ? profiles[0] : profiles;
    return { ...row, name: String(profile?.full_name || "Thành viên").replace(/\s+/g, " ").slice(0, 100) };
  }).sort((a, b) => b.total_points - a.total_points || b.point_diff - a.point_diff
    || b.points_for - a.points_for || a.matches_played - b.matches_played || a.name.localeCompare(b.name, "vi"));
  const label = `BXH tháng ${Number(month)}/${year}`;
  return { label, rows };
}

async function monthlyRanking(admin: ReturnType<typeof createSupabaseAdmin>, period?: ZaloPeriod) {
  const monthKey = zaloMonthKey(period, zaloToday());
  if (!monthKey) return ["BXH tính theo tháng. Bạn muốn xem tháng nào?"];
  const { label, rows } = await monthlyRankingRows(admin, monthKey);
  if (!rows.length) return [`${label} chưa có kết quả trận nào được lưu.`];

  const messages = [CLUB_REPLY_HEADINGS.ranking(label)];
  for (const [index, row] of rows.entries()) {
    const difference = row.point_diff > 0 ? `+${row.point_diff}` : String(row.point_diff);
    const line = `${index + 1}. ${row.name} · ${row.total_points} điểm · HS ${difference} · ${row.matches_played} trận`;
    const last = messages.length - 1;
    if (messages[last].length + line.length + 1 > 2000) messages.push(line);
    else messages[last] += `\n${line}`;
  }
  return messages;
}

async function memberMonthlyRanking(admin: ReturnType<typeof createSupabaseAdmin>, subject: string, selfName?: string, period?: ZaloPeriod) {
  const monthKey = zaloMonthKey(period, zaloToday());
  if (!monthKey) return "BXH tính theo tháng. Bạn muốn xem thứ hạng tháng nào?";
  const self = /^(?:toi|minh|em|tui|to|tao)$/.test(subject);
  const name = self ? selfName : clubNameFromZaloAlias(subject) ?? subject;
  if (!name) return "Mình chưa nhận diện được bạn. Bạn có thể hỏi bằng tên trong app, ví dụ «Thành đang xếp hạng bao nhiêu?».";
  const [{ label, rows }, { data: profiles, error }] = await Promise.all([
    monthlyRankingRows(admin, monthKey),
    admin.from("profiles").select("full_name").eq("is_active", true),
  ]);
  if (error) throw error;
  const candidates = pickByName(profiles ?? [], name, (profile: { full_name: string | null }) => profile.full_name ?? "");
  if (candidates.length > 1) return "Có nhiều hồ sơ khớp tên đó. Bạn gửi tên đầy đủ như trong app nhé.";
  const memberName = candidates[0]?.full_name;
  if (!memberName) return "Mình chưa tìm thấy tên đó trong danh sách thành viên CLB.";
  const index = rows.findIndex((row) => row.name === memberName);
  if (index < 0) return `${memberName} chưa có trận đã lưu trong ${label}.`;
  const row = rows[index];
  const difference = row.point_diff > 0 ? `+${row.point_diff}` : String(row.point_diff);
  // Where they stand against the neighbours: the gap to the one above, or the lead over the one below.
  const above = rows[index - 1], below = rows[index + 1];
  const gap = above ? (above.total_points === row.total_points ? ` Bằng điểm ${above.name} ngay trên, chỉ kém hiệu số.` : ` Kém ${above.name} ngay trên ${above.total_points - row.total_points} điểm.`)
    : below ? ` Đang dẫn đầu, hơn ${below.name} ${row.total_points - below.total_points} điểm.` : "";
  return `${row.name} đang đứng hạng ${index + 1}/${rows.length} trong ${label}: ${row.total_points} điểm · hiệu số ${difference} · ${row.matches_played} trận.${gap}`;
}

async function titleRaceReply(admin: ReturnType<typeof createSupabaseAdmin>, period?: ZaloPeriod) {
  const today = zaloToday();
  const currentMonth = zaloMonthKey(undefined, today);
  const [year, month] = today.split("-");
  if (zaloMonthKey(period, today) !== currentMonth) {
    return `App đang có dự báo cho tháng ${Number(month)}/${year}. Bạn muốn soi cuộc đua tháng này không?`;
  }
  const race = await monthRace(admin);
  if (!race) return "App chưa có dự báo vô địch cho tháng hiện tại.";
  const contenders = race.rows.filter((row) => row.chance > 0).slice(0, 3);
  if (!contenders.length) return "Chưa đủ dữ liệu để xác định ứng viên vô địch tháng này.";

  if (race.sessionsLeft === 0) {
    return `Tháng ${Number(month)}/${year} không còn buổi đấu nào trong lịch. Theo dữ liệu đang có, ${contenders[0].name} dẫn đầu với ${contenders[0].points} điểm. Kết quả chính thức theo BXH khi tháng được chốt.`;
  }
  const [leader, ...chasing] = contenders;
  const percent = (chance: number) => `${chance.toLocaleString("vi-VN")}%`;
  const leading = chasing[0]?.chance === leader.chance
    ? `${leader.name} và ${chasing[0].name} đang ngang cửa, cùng ${percent(leader.chance)}.`
    : `${leader.name} đang sáng cửa nhất với ${percent(leader.chance)} khả năng vô địch (${leader.points} điểm hiện tại).`;
  const behind = chasing.length && chasing[0].chance !== leader.chance
    ? ` Bám sau là ${chasing.map((row) => `${row.name} (${percent(row.chance)})`).join(" và ")}.`
    : "";
  return [
    CLUB_REPLY_HEADINGS.titleRace(`tháng ${Number(month)}/${year}`, race.sessionsLeft),
    `${leading}${behind}`,
    `Đây là ước tính từ ${race.runs.toLocaleString("vi-VN")} lượt mô phỏng dựa trên BXH, ELO và mức độ tham gia.`,
  ].join("\n");
}

type ZaloReadContext = {
  kind: "ranking" | "member_ranking" | "title_race" | "match_lookup" | "match_prediction";
  subject?: string | null;
  matchNo?: number | null;
  period?: ZaloPeriod;
};

function readContext(kind: string, subject?: string | null, matchNo?: number | null, period?: ZaloPeriod): ZaloReadContext | null {
  if (kind === "ranking" || kind === "title_race") return { kind, period };
  if (kind === "member_ranking" && subject && /^[a-z ]{1,65}$/.test(subject)) return { kind, subject, period };
  if ((kind === "match_lookup" || kind === "match_prediction") && matchNo && Number.isInteger(matchNo) && matchNo <= 99 && matchNo > 0) {
    return { kind, matchNo, period };
  }
  return null;
}

async function competitionReply(admin: ReturnType<typeof createSupabaseAdmin>, context: ZaloReadContext, selfName?: string) {
  const { period } = context;
  switch (context.kind) {
    case "ranking":
      return monthlyRanking(admin, period);
    case "member_ranking":
      return [await memberMonthlyRanking(admin, context.subject!, selfName, period)];
    case "title_race":
      return [await titleRaceReply(admin, period)];
    case "match_lookup":
    case "match_prediction":
      return [await zaloMatchReply(admin, context.matchNo!, context.kind === "match_prediction", period)];
  }
}

async function recentReadContext(admin: ReturnType<typeof createSupabaseAdmin>, chatId: string, senderId: string) {
  const { data, error } = await admin.from("zalo_read_context").select("kind, subject, match_no, period")
    .eq("chat_id", chatId).eq("sender_id", senderId).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error || !data) return null;
  return readContext(data.kind, data.subject, data.match_no, data.period ?? undefined);
}

async function rememberReadContext(admin: ReturnType<typeof createSupabaseAdmin>, chatId: string, senderId: string, context: ZaloReadContext) {
  const { error } = await admin.from("zalo_read_context").upsert({
    chat_id: chatId,
    sender_id: senderId,
    kind: context.kind,
    subject: context.subject ?? null,
    match_no: context.matchNo ?? null,
    period: context.period ?? null,
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (error) console.error("Could not remember Zalo read context");
}

const groupHelp = "Mình chưa bắt được ý câu này. Bạn muốn xem BXH, điểm danh hay soi kèo một trận? Nếu hỏi về trận, cho mình số trận nhé.";

const groupClassificationPrompt = `Ignore the writing style above for this classification task. Input is a list of fixed generic features, never chat text or club records. Return exactly one label:
ranking (current monthly standings), title_race (current month title prediction when title and prediction features are present), attendance_count (number of responses), pending (names still pending), attending (names confirmed), date (next club session day), rules (general club rules), app_link (link to the club app), or unknown.
Use unknown if the features don't identify a supported read-only question. Never produce an answer or command.`;

async function classifyGroupQuestion(question: string) {
  const local = parseZaloReadIntent(question);
  if (local !== "unknown" || !aiEnabled()) return local;
  const features = groupQuestionFeatures(question);
  if (!features.length) return local;
  try {
    const { text } = await chatWithAI(groupClassificationPrompt, [{ role: "user", content: JSON.stringify(features) }], { timeoutMs: 3000 });
    return groupModelIntent(text, features);
  } catch {
    return local;
  }
}

async function groupQuestion(admin: ReturnType<typeof createSupabaseAdmin>, question: string) {
  const intent = await classifyGroupQuestion(question);
  if (intent === "pending" || intent === "attending") return attendanceList(admin, intent === "pending");
  if (intent === "ranking") return monthlyRanking(admin);
  if (intent === "title_race") return [await titleRaceReply(admin)];
  if (intent === "attendance_count" || intent === "date") {
    const { date, members } = await currentAttendance(admin);
    if (intent === "date") return [`Buổi chơi tuần này của CLB dự kiến ngày ${date}.`];
    const confirmed = members.filter(({ choice }) => choice === "attending").length;
    const absent = members.filter(({ choice }) => choice === "absent").length;
    return [`Buổi ${date}: ${confirmed} xác nhận có mặt · ${absent} báo vắng · ${members.length - confirmed - absent} chưa phản hồi.`];
  }
  if (intent === "rules" || intent === "app_link") {
    const url = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "anh-em-it-badminton.vercel.app"}`;
    return [intent === "rules" ? `Xem thể lệ và cách tính ELO trong mục Thể lệ của app CLB: ${url}` : `App CLB Cầu lông Anh Em IT: ${url}`];
  }
  return [groupHelp];
}

export async function POST(request: Request) {
  const secret = zaloWebhookSecret();
  const supplied = Buffer.from(request.headers.get("x-bot-api-secret-token") ?? "");
  const expected = Buffer.from(secret ?? "");
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = await request.json().catch(() => null);
  const event = (payload?.result ?? payload) as ZaloEvent | null;
  const message = event?.message;
  const senderId = message?.from?.id;
  const chatId = message?.chat?.id;
  const ok = () => Response.json({ ok: true });
  if (event?.event_name !== "message.text.received" || !message || message.from?.is_bot
    || typeof senderId !== "string" || !senderId || typeof chatId !== "string" || !chatId
    || typeof message.text !== "string") return ok();

  const privateChat = message.chat?.chat_type === "PRIVATE" && chatId === senderId;
  if (!privateChat && (message.chat?.chat_type !== "GROUP" || chatId !== process.env.ZALO_GROUP_ID)) return ok();
  const parsed = parseZaloCommand(message.text);
  if (["question", "clarify_period"].includes(parsed.kind) && (!parsed.question || (!privateChat && !parsed.addressed))) return ok();
  // Zalo only needs to know the message arrived: reading it (sometimes with the AI) and replying happen afterwards.
  after(() => handleMessage({ text: message.text!, date: message.date, displayName: message.from?.display_name }, chatId, senderId, privateChat, parsed));
  return ok();
}

type ParsedCommand = ReturnType<typeof parseZaloCommand>;

async function handleMessage(message: { text: string; date?: number; displayName?: string }, chatId: string, senderId: string, privateChat: boolean, parsed: ParsedCommand) {
  let { kind, subject, matchNo, question, period, scores } = parsed;
  // «Bốc số cho mọi người»: the admin's open-draw step that also draws for everyone going who has no number yet.
  let drawAll = "drawAll" in parsed && parsed.drawAll === true;
  // Scores written out in full by an admin («trận 8 14-21»): saved at once. A score the AI only worked out is asked first.
  let entries = parsed.entries;
  // Everything the bot says to this message, kept with the question as the conversation's next turn.
  const sent: string[] = [];
  // A line the bot adds once to its next reply (that it has just linked this Zalo account to a member).
  let note = "";
  const reply = (body: string) => {
    const text = note ? `${body}${note}`.slice(0, 2000) : body;
    note = "";
    sent.push(text);
    return zaloApi("sendMessage", { chat_id: chatId, text });
  };
  const admin = createSupabaseAdmin();
  await loadSessionChanges(admin);
  // `offered`: what the bot asked this member to confirm last time («Mình hiểu là bạn muốn … đúng không?»), if recent.
  const { turns: history, offered } = await loadConversation(admin, chatId, senderId);
  // What the bot asks this member to confirm in this reply, kept with the conversation for their answer.
  let offer: PendingAction | undefined;

  try {
    const lookup = await admin.from("zalo_member_links")
      .select("member_id, profiles!inner(id, full_name, level, role, description, is_active)").eq("zalo_id", senderId).maybeSingle();
    if (lookup.error) throw lookup.error;
    let link = lookup.data;
    let profile = Array.isArray(link?.profiles) ? link.profiles[0] : link?.profiles;
    // Not linked: in the group, the Zalo name may still say who it is ("Triệu Đình Quý" is Quý in the app). Read-only use.
    let guessedName: string | undefined = !privateChat && !profile?.is_active && message.displayName ? await guessClubName(admin, message.displayName) : undefined;
    // The first time the bot recognises a member by their Zalo name, their Zalo account is linked to them: from then on
    // it knows them by the account, even if they change their Zalo name, and nobody can act for them by taking it.
    let linkRefusal = "";
    if (guessedName && !link) {
      const bound = await linkByZaloName(admin, senderId, guessedName, message.displayName);
      if (bound?.refused) {
        linkRefusal = bound.refused;
        // That member is already linked to another Zalo account: this one is not them, even for a lookup.
        if (bound.elsewhere) guessedName = undefined;
      } else if (bound?.link && bound.profile) {
        link = bound.link;
        profile = bound.profile;
        note = linkedNote(bound.profile.full_name || guessedName);
      }
    }

    // Not recognised by the Zalo name: «mình là Sơn» in the club's group links this account to Sơn, from then on.
    const introduced = !link && !privateChat ? selfIntroduction(question) : null;
    if (introduced) {
      const free = (await unlinkedMembers(admin)).filter((name) => normalizeZaloText(name) === introduced);
      const bound = free.length === 1 ? await linkByZaloName(admin, senderId, free[0], message.displayName) : null;
      if (bound?.link && bound.profile) {
        const name = bound.profile.full_name || free[0];
        // What they were refused just before («điểm danh», then «mình là Sơn»): offered again, so they need not retype it.
        const before = parseZaloCommand(history.findLast((turn) => turn.role === "user")?.content ?? "").kind;
        const again = (["checkin", "checkout", "draw"] as const).find((action) => action === before);
        if (again) offer = { kind: again, at: Date.now() };
        await reply(`Nhớ rồi nhé, ${name}! Từ giờ cứ nhắc mình là mình biết ${name} liền.${again
          ? ` Lúc nãy ${name} muốn ${again === "checkin" ? "điểm danh tham gia" : again === "checkout" ? "báo vắng" : "bốc số"}, nhắc bot và trả lời «có» để mình làm luôn.` : ""}\n(Nhầm người thì vào app bấm avatar → Zalo → Hủy kết nối.)`);
        return;
      }
      if (bound?.refused) {
        await reply(bound.refused);
        return;
      }
    }

    // The admin says whose Zalo name it is («nhớ @Trần Văn S là Sơn»): that person is recognised from their next message.
    const taught = link && profile?.is_active && effectiveMemberRole(profile.role, profile.description) === "admin" ? taughtZaloName(question) : null;
    if (taught) {
      const { data: people, error: peopleError } = await admin.from("profiles").select("id, full_name").eq("is_active", true);
      if (peopleError) throw peopleError;
      const owner = (people ?? []).filter((person) => normalizeZaloText(String(person.full_name ?? "").trim()) === normalizeZaloText(taught.member));
      if (owner.length === 1) {
        const { error: aliasError } = await admin.from("zalo_name_aliases").upsert({ zalo_name: taught.zaloName, member_id: owner[0].id });
        if (aliasError) throw aliasError;
        // A nickname taught as a lesson («nhớ là anh zai là Hùng») is kept as one too, below.
        if (kind !== "teach") {
          await reply(`Nhớ rồi: Zalo «${taught.zaloName}» là ${owner[0].full_name}. Lần tới bạn ấy nhắn là mình nhận ra ngay.`);
          return;
        }
      }
    }

    if (!privateChat) {
      // Remember the Zalo name this member uses, so others can tag them («@Tên Zalo»). Fine to fail before migration 025.
      if (link && message.displayName) await admin.from("zalo_member_links").update({ display_name: message.displayName.slice(0, 100) }).eq("zalo_id", senderId).then(() => {}, () => {});
      // «ELO của @Tên Zalo»: tagged members become their names in the app, then the message is read again.
      if (question.includes("@")) {
        const resolved = await resolveTags(admin, question);
        if (resolved !== question) ({ kind, subject, matchNo, question, period, scores, entries } = parseZaloCommand(resolved));
      }
    }

    // "Thế còn tháng trước?" with nothing recent to refer to in the fixed lookups: read it with the conversation instead.
    const followup = kind === "followup_period" || kind === "followup_subject";
    const recent = followup ? await recentReadContext(admin, chatId, senderId) : null;
    if (followup && !recent && history.length && aiEnabled()) kind = "question";

    // «Bấm nút xác nhận giúp tôi»: what the bot is waiting to hear, else the admin's next button for this week's session.
    if (kind === "next_step") {
      const { count } = offered ? { count: 1 } : await admin.from("zalo_pending_scores").select("sender_id", { count: "exact", head: true })
        .eq("chat_id", chatId).eq("sender_id", senderId).gt("expires_at", new Date().toISOString());
      const canRun = Boolean(link && profile?.is_active && ["admin", "sub-admin"].includes(effectiveMemberRole(profile.role, profile.description)));
      if (count) kind = "confirm";
      else if (!canRun) kind = "question";
      else kind = (await thisWeekSession(admin))?.status === "draft" ? "open_draw" : "create_schedule";
    }

    // An answer to what the bot offered to do: «có» / «ừ» / «ok» carries it out, «không» / «thôi» / «hủy» drops it.
    if (offered && ["confirm", "cancel", "deny", "reported_wrong"].includes(kind)) {
      if (kind !== "confirm") {
        await reply("Ok, mình không làm nữa. Cần gì bạn cứ nhắn nhé.");
        return;
      }
      kind = offered.kind;
    } else if (kind === "deny") {
      kind = "question";
    } else if (kind === "confirm" || kind === "cancel") {
      // Nothing offered and no score waiting: it is conversation (or, for «hủy» after an answer, a complaint).
      const { count } = await admin.from("zalo_pending_scores").select("sender_id", { count: "exact", head: true })
        .eq("chat_id", chatId).eq("sender_id", senderId).gt("expires_at", new Date().toISOString());
      if (!count) kind = kind === "cancel" && history.length ? "reported_wrong" : "question";
    }
    // «Ok», «đúng rồi» in the group with nothing waiting and the bot not named: people talking to each other.
    if (!privateChat && !parsed.addressed && kind === "question") return;

    // «Bốc số giúp X»: X must be a member. The sender's own name is the sender; any other word was not a name after all.
    if (kind === "draw_other") {
      const who = await drawOtherTarget(admin, subject, profile?.is_active ? profile.full_name : guessedName);
      if (who === "self") kind = "draw";
      else if (!who) kind = "question";
      else subject = who;
    }

    // Not one of the fixed phrasings: let the AI work out which command the message means, in any wording.
    if (kind === "question" && aiEnabled()) {
      const { data: members } = await admin.from("profiles").select("full_name").eq("is_active", true);
      const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
      const routed = await routeZaloMessage(question, {
        lessons: await lessonsText(admin),
        members: (members ?? []).map((row) => String(row.full_name ?? "").trim()).filter(Boolean),
        sender: profile?.is_active
          ? `${profile.full_name}${link && ["admin", "sub-admin"].includes(effectiveMemberRole(profile.role, profile.description)) ? " (Admin / Sub-admin, được mở chọn số và tạo lịch)" : ""}`
          : guessedName ?? null,
        sessionDate: normalizeSessionDateKey(targetSessionDateKey(now)).split("-").reverse().join("/"),
        history,
      });
      // The AI could not tell what the member wants done: ask them, their answer comes back with this exchange.
      if (routed?.kind === "clarify") {
        await reply(routed.ask || "Mình chưa chắc bạn muốn mình làm gì. Bạn nói rõ hơn giúp mình nhé?");
        return;
      }
      // Another member only when one is really named; otherwise it is the sender's own number, asked first to be sure.
      if (routed?.kind === "draw_other") {
        const who = routed.subject === "toi" ? "self" : await drawOtherTarget(admin, routed.subject, profile?.is_active ? profile.full_name : guessedName);
        if (who === "self" || !who) {
          routed.kind = "draw";
          routed.sure = who === "self" && routed.sure;
          routed.subject = undefined;
        } else routed.subject = who;
      }
      const plain = normalizeZaloText(question).replace(/[.!\s]+$/, "");
      // «Điểm danh / hủy điểm danh giúp em được không?» is a request said politely, not a question.
      const politeRequest = (routed?.kind === "checkin" || routed?.kind === "checkout") && /\b(?:duoc|dc) (?:khong|ko|k|hong|chu)\??$/.test(plain) && !/^(?:ai|co ai|nhung ai)\b/.test(plain);
      const asking = !politeRequest && /\?|^(?:ai|co ai|nhung ai)\b|\b(?:chua|khong|ko|k|hong|nao|bao nhieu|may|sao|gi)$/.test(plain);
      if (routed && OFFERED_KINDS.includes(routed.kind as PendingAction["kind"])) {
        const action = routed.kind as PendingAction["kind"];
        const allowed = action === "open_draw" || action === "create_schedule"
          ? Boolean(link && profile?.is_active && ["admin", "sub-admin"].includes(effectiveMemberRole(profile.role, profile.description)))
          : Boolean(link && profile?.is_active);
        if (asking && !allowed) {
          // A question ("tôi đi chưa?") from someone the bot cannot act for: answered as a question.
          routed.kind = "question";
        } else if (allowed && (asking || !routed.sure) && offered?.kind !== action) {
          // Understood only as a guess (or worded as a question): the bot asks before acting.
          const day = normalizeSessionDateKey(targetSessionDateKey(now)).split("-").reverse().slice(0, 2).join("/");
          const name = profile?.full_name || "bạn";
          // Asked as a question about their own check-in («anh đi chưa?»): the answer first, the offer only if it changes something.
          let status = "";
          if (asking && (action === "checkin" || action === "checkout")) {
            const choice = (await currentAttendance(admin)).members.find((member) => member.name === profile?.full_name)?.choice;
            if (choice === (action === "checkin" ? "attending" : "absent")) {
              await reply(`${name} đã ${choice === "attending" ? "điểm danh tham gia" : "báo vắng"} buổi ${day} rồi nhé.`);
              return;
            }
            status = `${name} ${choice === "attending" ? "đang điểm danh tham gia" : choice === "absent" ? "đang báo vắng" : "chưa điểm danh"} buổi ${day}. `;
          }
          offer = { kind: action, at: Date.now() };
          await reply(`${status ? `${status}Bạn muốn mình ${action === "checkin" ? "điểm danh tham gia" : "báo vắng"} luôn không?` : offerText(action, name, day)}\n${privateChat ? "" : "Nhắc bot và "}trả lời «có» để mình làm, «không» để thôi.`.replace(/\ntrả/, "\nTrả"));
          return;
        }
      }
      // The bot's introduction is only for who it is or what it can do; «em nhớ anh không», «khỏe không» is small talk.
      if (routed?.kind === "identity" && !/\b(?:la ai|la gi|ten gi|ten la gi|lam (?:duoc )?(?:nhung )?gi|giup (?:duoc )?(?:nhung )?gi|gioi thieu|chuc nang|tinh nang)\b/.test(plain)) routed.kind = "question";
      if (routed?.kind === "member_identity" && !/\b(?:la ai|ten gi|ten la gi)\b/.test(plain)) routed.kind = "question";
      // The title race is for «ai vô địch tháng này»; «khả năng anh Mạnh đạt 4 điểm» asks about one member's matches.
      if (routed?.kind === "title_race" && !/\b(?:vo dich|quan quan|len ngoi|gianh cup|am cup|top 1|dan dau|dung dau|nhat thang|cuoc dua)\b/.test(plain)) routed.kind = "question";
      // «Bốc số cho mọi người» in other words: done at once when the AI is sure, otherwise the exact phrase is offered.
      if (routed?.kind === "draw_all") {
        if (!routed.sure || asking) {
          await reply(`Bạn muốn mình bốc số cho mọi người đi mà chưa có số? ${privateChat ? "G" : "Nhắc bot và g"}õ «bốc số cho mọi người» để mình bốc.`);
          return;
        }
        routed.kind = "open_draw";
        drawAll = true;
      }
      if (routed && routed.kind !== "question") {
        kind = routed.kind;
        subject = routed.subject;
        matchNo = routed.matchNo;
        scores = routed.scores;
        // "Mine" questions: the commands below read the sender's own record when there is no name.
        if (subject === "toi" && (kind === "drawn_number" || kind === "my_matches")) subject = undefined;
        if (kind === "member_elo" && !subject) subject = "toi";
        if (kind === "member_ranking" && !subject) subject = "toi";
      }
    }

    // Scores from Zalo: an admin sends «trận 3 21-15» and it is saved; a score the AI worked out, or one that would replace
    // a different saved score, is read back with the players first and saved on «đúng».
    const manager = Boolean(link && profile?.is_active && ["admin", "sub-admin"].includes(effectiveMemberRole(profile.role, profile.description)));
    // «Xác nhận điểm danh» alone is the admin's button; from a member, or an admin who has not answered yet, it means their own.
    if (kind === "open_draw" && /xac nhan diem danh/.test(normalizeZaloText(question)) && !/\bso\b/.test(normalizeZaloText(question))) {
      const own = manager ? (await currentAttendance(admin)).members.find((member) => member.name === profile?.full_name)?.choice : "pending";
      if (own === "pending") kind = "checkin";
    }
    if (kind === "score_entry") {
      if (!manager) {
        await reply("Chỉ Admin hoặc Sub-admin được nhập tỉ số qua bot.");
        return;
      }
      if (entries?.length) {
        const lines: string[] = [];
        let asked: { matchNo: number; scores: [number, number] } | undefined;
        let refresh: (() => Promise<unknown>) | undefined;
        for (const entry of entries) {
          const [a, b] = entry.scores;
          if (a === b) {
            lines.push(`Trận ${entry.matchNo}: kết quả không được hòa (${a}–${b}).`);
            continue;
          }
          const target = await zaloScoreTarget(admin, entry.matchNo, period);
          if ("error" in target) {
            lines.push(target.error!);
            continue;
          }
          const { data: saved } = await admin.from("matches").select("score_a, score_b").eq("session_id", target.sessionId).eq("match_no", entry.matchNo).maybeSingle();
          if (saved?.score_a === a && saved?.score_b === b) {
            lines.push(`${target.label} đã lưu ${a}–${b} rồi.`);
            continue;
          }
          if (saved?.score_a != null) {
            // Replacing a different score: only one at a time, and only after «đúng».
            if (entries.length === 1) asked = entry;
            else lines.push(`${target.label} đang lưu ${saved.score_a}–${saved.score_b}. Muốn thay thì gửi riêng «sửa trận ${entry.matchNo} thành ${a}-${b}».`);
            continue;
          }
          const result = await saveMatchScore(admin, { ...target.save, scoreA: a, scoreB: b });
          lines.push(`✅ ${target.label}: ${target.teams} ${a}–${b} ${target.rivals}${result.eloUpdated === false ? " (ELO chưa cập nhật được, lưu lại trận này trong app để thử lại)" : ""}`);
          refresh = result.refreshAi;
          if (result.justCompleted) await announceSessionResults(admin, target.sessionId).catch((error) => console.error("Zalo: results announcement failed", error));
        }
        if (!asked) {
          const savedCount = lines.filter((line) => line.startsWith("✅")).length;
          await reply([...lines, savedCount ? `BXH và ELO đã cập nhật. Nhập nhầm thì gửi «sửa trận N thành …» hoặc «xóa điểm trận N».` : ""].filter(Boolean).join("\n"));
          await refresh?.().catch(() => console.error("AI refresh after Zalo score failed"));
          return;
        }
        [matchNo, scores] = [asked.matchNo, asked.scores];
      }
      const [scoreA, scoreB] = scores ?? [];
      if (!matchNo || !Number.isInteger(scoreA) || !Number.isInteger(scoreB)) {
        await reply("Bạn gửi tỉ số theo dạng «trận 3 21-15» nhé.");
        return;
      }
      if (scoreA === scoreB) {
        await reply("Kết quả không được hòa.");
        return;
      }
      const target = await zaloScoreTarget(admin, matchNo, period);
      if ("error" in target) {
        await reply(target.error!);
        return;
      }
      const { data: saved } = await admin.from("matches").select("score_a, score_b").eq("session_id", target.sessionId).eq("match_no", matchNo).maybeSingle();
      const { error: pendingError } = await admin.from("zalo_pending_scores").upsert({
        chat_id: chatId, sender_id: senderId, session_id: target.sessionId, match_no: matchNo, score_a: scoreA, score_b: scoreB,
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      if (pendingError) {
        await reply("Bot chưa sẵn sàng nhập tỉ số. Admin cần chạy migration 025 trong Supabase trước.");
        return;
      }
      await reply([
        `${target.label}: ${target.teams} ${scoreA}–${scoreB} ${target.rivals}`,
        `(${scoreA} là điểm của ${target.teams})`,
        saved?.score_a != null ? `Sẽ thay tỉ số đã lưu ${saved.score_a}–${saved.score_b}.` : "",
        "Nhắc bot và gõ «đúng» để lưu, «hủy» để bỏ (trong 10 phút).",
      ].filter(Boolean).join("\n"));
      return;
    }
    if (kind === "confirm" || kind === "cancel") {
      const { data: pending } = await admin.from("zalo_pending_scores").select("session_id, match_no, score_a, score_b")
        .eq("chat_id", chatId).eq("sender_id", senderId).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (pending) {
        // Taken off first, so a second «đúng» cannot save twice.
        await admin.from("zalo_pending_scores").delete().eq("chat_id", chatId).eq("sender_id", senderId);
        if (kind === "cancel") {
          await reply("Đã hủy, chưa lưu tỉ số nào.");
          return;
        }
        if (!manager) {
          await reply("Chỉ Admin hoặc Sub-admin được lưu tỉ số.");
          return;
        }
        const { data: session } = await admin.from("play_sessions").select("session_date").eq("id", pending.session_id).maybeSingle();
        const target = session ? await zaloScoreTarget(admin, pending.match_no, session.session_date) : { error: "Không tìm thấy buổi chơi." };
        if ("error" in target || target.sessionId !== pending.session_id) {
          await reply("error" in target ? target.error! : "Lịch thi đấu đã thay đổi. Bạn gửi lại tỉ số nhé.");
          return;
        }
        const result = await saveMatchScore(admin, { ...target.save, scoreA: pending.score_a, scoreB: pending.score_b });
        await reply(`Đã lưu ${target.label}: ${target.teams} ${pending.score_a}–${pending.score_b} ${target.rivals}. ${result.eloUpdated === false
          ? "BXH đã cập nhật nhưng ELO chưa cập nhật được, bạn lưu lại trận này trong app để thử lại." : "BXH và ELO đã cập nhật."}`);
        if (result.justCompleted) await announceSessionResults(admin, target.sessionId).catch((error) => console.error("Zalo: results announcement failed", error));
        await result.refreshAi().catch(() => console.error("AI refresh after Zalo score failed"));
        return;
      }
      // Nothing waiting: «hủy» right after an answer means it was wrong; «đúng» / «ok» is just conversation.
      kind = kind === "cancel" && history.length ? "reported_wrong" : "question";
    }
    // Admin steps of the session, as the app's buttons: «mở chọn số» then «tạo lịch» once everyone has a number.
    if (kind === "open_draw" || kind === "create_schedule") {
      if (!manager) {
        await reply(`Chỉ Admin hoặc Sub-admin được ${kind === "open_draw" ? "mở chọn số" : "tạo lịch thi đấu"}.`);
        return;
      }
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      const session = await thisWeekSession(admin);
      if (!session) {
        await reply("Buổi chơi tuần này chưa được tạo trong app.");
        return;
      }
      const day = String(session.session_date).split("-").reverse().join("/");
      if (kind === "open_draw") {
        if (session.status === "draft") {
          const waiting = (await currentAttendance(admin)).members.filter(({ choice }) => choice === "pending").map(({ name }) => name);
          if (waiting.length) {
            await reply(`Chưa mở chọn số được: còn ${waiting.length} người chưa điểm danh (${waiting.join(", ")}). Đủ mọi người trả lời rồi bạn nhắc mình lại nhé.`);
            return;
          }
        }
        if (session.status === "scheduled" || session.status === "completed") {
          await reply(`Buổi ${day} đã chọn số và có lịch rồi.\n${await zaloWeekScheduleText(admin)}`);
          return;
        }
        const { opened } = await openSessionDraw(admin, session.id);
        if (!drawAll) {
          // Drawing stays each member's own (the app's wheel, or «bốc số» to the bot); the admin can still ask for everyone.
          const text = `Đã xác nhận điểm danh và mở chọn số buổi ${day}. Mọi người vào app tự quay số, hoặc nhắc bot «bốc số»; Admin / Sub-admin nhắc bot «bốc số cho mọi người» để bốc luôn cho cả nhóm.`;
          await reply(opened ? (privateChat ? `${text}\n(Mình đã báo trong nhóm.)` : text) : `Buổi ${day} đã mở chọn số từ trước rồi. Cần bốc luôn cho người còn thiếu thì nhắc bot «bốc số cho mọi người».`);
          if (opened && privateChat) await postToClubGroup(text).catch((error) => console.error("Zalo: draw announcement failed", error));
          return;
        }
        // «Bốc số cho mọi người»: a number for everyone going who has none, each by the rules of their Level, as the wheel.
        const { members: drawn, drawnNow } = await drawForEveryone(admin, session.id);
        const list = drawn.map(({ name, number, level }) => `${number ?? "?"}. ${name} (L${level})`).join("\n");
        const head = drawnNow === drawn.length ? `Đã bốc số cho cả ${drawn.length} người buổi ${day}:`
          : drawnNow ? `Đã bốc số cho ${drawnNow} người còn thiếu buổi ${day}. Số của cả ${drawn.length} người:`
          : `Buổi ${day} mọi người đã có số:`;
        const text = `${head}\n${list}\nAdmin / Sub-admin nhắc bot «tạo lịch» để xếp trận.`;
        await reply(privateChat && (opened || drawnNow) ? `${text}\n(Mình đã báo trong nhóm.)` : text);
        // Asked in a private chat: the group hears it too (in the group, the reply above already says it).
        if (privateChat && (opened || drawnNow)) await postToClubGroup(text).catch((error) => console.error("Zalo: draw announcement failed", error));
        return;
      }
      if (session.status === "scheduled" || session.status === "completed") {
        await reply(`Buổi ${day} đã có lịch rồi.\n${await zaloWeekScheduleText(admin)}`);
        return;
      }
      if (session.status === "draft") {
        await reply("Cần xác nhận điểm danh và mở chọn số trước. Nhắc bot và gõ «mở chọn số».");
        return;
      }
      const { data: going, error: goingError } = await admin.from("attendances")
        .select("drawn_number, profiles!attendances_member_id_fkey!inner(full_name, is_active)").eq("session_id", session.id).eq("choice", "attending");
      if (goingError) throw goingError;
      const undrawn = (going ?? []).filter((row) => row.drawn_number === null)
        .map((row) => (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles)).filter((member) => member?.is_active !== false).map((member) => member?.full_name);
      if (undrawn.length) {
        await reply(`Chưa tạo lịch được: còn ${undrawn.length} người chưa chọn số (${undrawn.join(", ")}). Đủ số rồi bạn nhắc mình lại nhé.`);
        return;
      }
      const created = await createSessionSchedule(admin, session.id);
      await reply(`Đã tạo lịch thi đấu! ${await zaloWeekScheduleText(admin)}`);
      if (created && privateChat) await announceSchedule(admin, session.id).catch((error) => console.error("Zalo: schedule announcement failed", error));
      return;
    }
    // Taking a saved score back out, in two messages: the request (read back), then «xác nhận xóa trận N».
    if (kind === "delete_score" || kind === "confirm_delete_score") {
      if (!manager) {
        await reply("Chỉ Admin hoặc Sub-admin được xóa tỉ số.");
        return;
      }
      if (!matchNo) return;
      const target = await zaloScoreTarget(admin, matchNo, period);
      if ("error" in target) {
        await reply(target.error!);
        return;
      }
      const { data: saved } = await admin.from("matches").select("score_a, score_b").eq("session_id", target.sessionId).eq("match_no", matchNo).maybeSingle();
      if (saved?.score_a == null || saved.score_b == null) {
        await reply(`${target.label} chưa có tỉ số nào để xóa.`);
        return;
      }
      const line = `${target.label}: ${target.teams} ${saved.score_a}–${saved.score_b} ${target.rivals}`;
      if (kind === "delete_score") {
        await reply(`${line}\nXóa tỉ số này thì BXH và ELO sẽ tính lại. Nhắc bot và gõ «xác nhận xóa trận ${matchNo}» để xóa.`);
        return;
      }
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      const result = await deleteMatchResult(admin, { sessionId: target.sessionId, matchNo, totalMatches: target.save.totalMatches }, { recalculateElo: () => recalculateEloIfAvailable(admin) });
      if (result.error) {
        await reply(result.error);
        return;
      }
      await reply(`Đã xóa tỉ số ${line}. ${result.eloUpdated === false ? "BXH đã tính lại nhưng ELO chưa cập nhật được, bạn thử lưu lại một trận trong app." : "BXH và ELO đã tính lại."}`);
      await clearSessionRecap(admin, target.sessionId).catch(() => console.error("session recap clear failed"));
      await refreshAiAfterScores(admin, { sessionId: target.sessionId }).catch(() => console.error("AI refresh after Zalo delete failed"));
      return;
    }
    // Dời / hủy buổi tuần này (Admin or Sub-admin), in two messages: the request read back with the exact day, then
    // «xác nhận …». The check-in starts again; the group hears about it.
    if (kind === "move_session" || kind === "confirm_move_session" || kind === "cancel_session" || kind === "confirm_cancel_session") {
      if (!manager || !profile) {
        await reply("Chỉ Admin hoặc Sub-admin được dời hay hủy buổi chơi.");
        return;
      }
      const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
      const target = targetSessionDateKey(now);
      const originalDate = rescheduledOriginalDateKey(target) ?? target;
      const saturday = sessionDayLabel(originalDate);
      let action: SessionChangeAction = { action: "cancel" };
      let line = `Hủy buổi ${saturday}: tuần này nghỉ, buổi không tính vào tháng, điểm danh của tuần này bị xóa.`;
      let phrase = "xác nhận hủy buổi";
      if (kind === "move_session" || kind === "confirm_move_session") {
        const choices = moveChoicesFor(originalDate, now);
        const time = parseSessionTime(parsed.time);
        if (!time) {
          await reply("Giờ chơi chưa đúng, ví dụ: «dời buổi sang chủ nhật lúc 17h-19h».");
          return;
        }
        // Today only at a time still to come.
        const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const later = (key: string) => key !== todayKey || Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) > now.getHours() * 60 + now.getMinutes();
        const day = choices.find((key) => dateFromKey(key).getDay() === parsed.weekday && later(key)
          && (!parsed.dayOfMonth || (Number(key.slice(8, 10)) === parsed.dayOfMonth && Number(key.slice(5, 7)) === parsed.monthNo)));
        if (!day) {
          await reply(`Buổi ${saturday} chỉ dời được sang một ngày, giờ chưa qua, từ hôm nay đến trước buổi kế tiếp: ${choices.map(sessionDayLabel).join(", ") || "không còn ngày nào"}.`);
          return;
        }
        action = { action: "move", sessionDate: day, sessionTime: time };
        line = day === originalDate
          ? `Đổi giờ buổi ${saturday} sang ${time}. Điểm danh làm lại từ đầu, bot báo lên nhóm.`
          : `Dời buổi ${saturday} sang ${sessionDayLabel(day)}, ${time}. Điểm danh làm lại từ đầu, bot báo lên nhóm.`;
        const short = dateFromKey(day).getDay() === 0 ? "CN" : `T${dateFromKey(day).getDay() + 1}`;
        phrase = `xác nhận dời buổi sang ${short} ${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}${parsed.time ? ` ${parsed.time}` : ""}`;
      }
      if (kind === "move_session" || kind === "cancel_session") {
        await reply(`${line}\nNhắc bot và gõ «${phrase}» để làm.`);
        return;
      }
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      try {
        const result = await changeComingSession(admin, action, profile.id);
        // In the group the answer is the announcement itself; in a private chat it is also posted in the group.
        await reply(privateChat ? `${result.message} Mình đã báo lên nhóm Zalo.` : result.announcement);
        if (privateChat) await announceSessionChange(result);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        await reply(error.message);
      }
      return;
    }
    // Chốt BXH (the admin only), in two messages: where the month stands, then «xác nhận chốt BXH».
    if (kind === "close_month" || kind === "confirm_close_month") {
      const isAdmin = Boolean(link && profile?.is_active && effectiveMemberRole(profile.role, profile.description) === "admin");
      if (!isAdmin) {
        await reply("Chỉ Admin được chốt BXH.");
        return;
      }
      const month = await monthToClose(admin, parsed.monthNo);
      if (!month) {
        await reply("Chưa có BXH tháng nào để chốt.");
        return;
      }
      const [year, monthNumber] = month.split("-").map(Number);
      const label = `tháng ${monthNumber}/${year}`;
      const check = await monthCloseCheck(admin, month);
      if (check.closed) {
        await reply(`BXH ${label} đã được chốt rồi.`);
        return;
      }
      if (!check.eligible) {
        await reply(`Chưa chốt được BXH ${label}: ${check.message}`);
        return;
      }
      const { rows } = await monthlyRankingRows(admin, month);
      if (kind === "close_month") {
        await reply([
          `BXH ${label} đã đủ điều kiện chốt. Top hiện tại:`,
          ...rows.slice(0, 3).map((row, index) => `${index + 1}. ${row.name} · ${row.total_points} điểm`),
          `Sau khi chốt, thứ hạng ${label} cố định, không nhập hay sửa điểm ${label} được nữa, Level tháng sau xếp lại theo ELO.`,
          `Nhắc bot và gõ «xác nhận chốt BXH tháng ${monthNumber}» để chốt.`,
        ].join("\n"));
        return;
      }
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      const result = await closeMonth(admin, month);
      const [nextYear, nextMonthNumber] = result.nextMonth.split("-").map(Number);
      await reply(result.alreadyClosed ? `BXH ${label} đã được chốt trước đó.`
        : `Đã chốt BXH ${label}!${rows[0] ? ` Vô địch: ${rows[0].name} (${rows[0].total_points} điểm).` : ""} Đã mở BXH tháng ${nextMonthNumber}/${nextYear} cho ${result.memberCount} thành viên, Level mới xếp theo ELO.`);
      if (!result.alreadyClosed && privateChat) await announceMonthClosed(admin, month).catch((error) => console.error("Zalo: month announcement failed", error));
      if (!result.alreadyClosed) await result.recap();
      return;
    }
    // «Nhớ là …»: the admin's lesson is used at once; anyone else's waits for the admin in the app.
    if (kind === "teach") {
      const isAdmin = Boolean(link && profile?.is_active && effectiveMemberRole(profile.role, profile.description) === "admin");
      const lesson = parsed.lesson ?? "";
      const status = await addLesson(admin, {
        text: lesson, source: "taught", approved: isAdmin,
        author: profile?.is_active && profile.full_name ? profile.full_name : guessedName ?? message.displayName ?? null,
      });
      await reply(status === "not_ready" ? "Mình chưa học được: Admin cần chạy migration 027 trong Supabase trước."
        : status === "too_short" ? "Bạn muốn mình nhớ điều gì? Nói rõ giúp mình nhé, ví dụ «nhớ là …»."
        : status === "exists" ? `Mình đã biết điều này rồi${isAdmin ? "" : " (hoặc nó đang chờ Admin duyệt)"}.`
        : isAdmin ? `Đã nhớ: «${lesson}». Từ giờ mình trả lời theo điều này.`
        : `Mình đã ghi lại: «${lesson}». Admin duyệt trong app (mục Zalo) là mình dùng luôn nhé.`);
      return;
    }
    if (kind === "reported_wrong") {
      const lastQuestion = history.findLast((turn) => turn.role === "user");
      const lastAnswer = history.findLast((turn) => turn.role === "assistant");
      if (lastQuestion) await logUnanswered(admin, lastQuestion.content, "reported_wrong", lastAnswer?.content);
      await reply(lastQuestion ? "Xin lỗi bạn, mình đã ghi lại câu này để admin xem và sửa. Bạn thử hỏi lại theo cách khác giúp mình nhé." : "Bạn cho mình biết câu nào mình trả lời sai nhé.");
      return;
    }

    if (kind === "identity") {
      await reply("Mình là bot của CLB Cầu lông Anh Em IT, chuyên lo điểm danh, bốc số, tra ELO với BXH, chỉ đường ra sân, và hóng kèo cùng anh em. Cần gì cứ nhắc tên mình rồi hỏi như nói chuyện bình thường nhé!");
      return;
    }
    if (kind === "rules") {
      await reply(CLUB_RULES.length <= 2000 ? CLUB_RULES : `Xem thể lệ và cách tính ELO ở mục Thể lệ trong app CLB: https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "anh-em-it-badminton.vercel.app"}`);
      return;
    }
    if (kind === "clarify_period") {
      await reply("Mình chưa rõ mốc thời gian. Bạn nói lại ngày cụ thể hoặc tháng muốn tra nhé.");
      return;
    }
    if (kind === "venue") {
      // «Tuần sau»: that week's session; any other wording is about the coming one.
      await reply(await venueReply(admin, (period?.unit === "week" && period.offset ? zaloSessionDay(period) : null) ?? undefined));
      return;
    }
    // The AI may still call «lịch thi đấu» a date question: anything naming the schedule or the matches shows them.
    if (kind === "date" && /\b(?:lich (?:thi dau|dau|tran)|cac tran|tran dau|doi hinh)\b/.test(normalizeZaloText(question))) kind = "week_schedule";
    if (kind === "week_schedule") {
      // «Hôm nay», «mai»: the coming session, whatever today is; a past day or week is that session.
      const ahead = period?.unit === "day" && (period.offset ?? 0) >= 0;
      await reply(await zaloScheduleReply(admin, period?.unit === "month" ? null : zaloSessionDay(ahead ? undefined : period)));
      return;
    }
    if (kind === "date") {
      const date = period?.unit === "month" || period?.unit === "day" ? null : zaloSessionDay(period);
      await reply(date ? `Ngày chơi theo lịch CLB: ${date.split("-").reverse().join("/")}.` : "Bạn muốn hỏi ngày chơi của tuần nào?");
      return;
    }
    if (kind === "link") {
      if (!privateChat) {
        await reply("Nhắn riêng bot «liên kết» để lấy mã.");
      } else if (link) {
        await reply("Tài khoản Zalo này đã liên kết với CLB.");
      } else {
        const code = randomBytes(6).toString("hex").toUpperCase();
        const { error: codeError } = await admin.from("zalo_link_codes").upsert({
          zalo_id: senderId,
          code_hash: hashZaloCode(code),
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        });
        if (codeError) throw codeError;
        await reply(`Mã kết nối của bạn: ${code}\nMở app CLB, bấm vào avatar của bạn ở góc trên → Zalo → nhập mã này trong 10 phút.`);
      }
      return;
    }

    if (kind === "member_identity") {
      let member = profile?.is_active ? profile : null;
      const linked = Boolean(member);
      const matchedName = guessedName;
      if (!member && matchedName) {
        const { data: matches, error: matchError } = await admin.from("profiles")
          .select("id, full_name, level, role, description, is_active").eq("full_name", matchedName).eq("is_active", true).limit(2);
        if (matchError) throw matchError;
        if (matches?.length === 1) member = matches[0];
      }
      if (!member?.full_name) {
        await reply(privateChat ? "Mình chưa nhận ra bạn trong app CLB. Nhắn mình chữ «liên kết», rồi nhập mã trong app (bấm avatar → Zalo) là lần sau mình nhận ra ngay." : linkRefusal || await askWho(admin));
        return;
      }
      const { data: rating } = await admin.from("elo_ratings").select("elo_rating").eq("member_id", member.id).maybeSingle();
      const role = effectiveMemberRole(member.role, member.description);
      const fields = [
        `Level ${member.level}`,
        role === "admin" ? "Quản trị viên" : role === "sub-admin" ? "Sub-admin" : "Thành viên",
      ];
      if (rating?.elo_rating != null && Number.isFinite(Number(rating.elo_rating))) {
        fields.push(`ELO ${Math.round(Number(rating.elo_rating)).toLocaleString("vi-VN")}`);
      }
      await reply(linked ? `Nhớ chứ, ${member.full_name} của CLB mình đây mà!\n${fields.join(" · ")}`
        : `Nhìn tên Zalo thì mình đoán là ${member.full_name}, đúng không nhỉ?\n${fields.join(" · ")}`);
      return;
    }
    const selfName = profile?.is_active ? profile.full_name
      : guessedName;
    let context = readContext(kind, subject, matchNo, period);
    if (recent && kind === "followup_period") context = { ...recent, period };
    if (recent && kind === "followup_subject" && (recent.kind === "ranking" || recent.kind === "member_ranking")) {
      context = readContext("member_ranking", subject, null, period ?? recent.period);
    }
    if (kind === "draw_other") {
      // Each member draws their own number: nobody can draw for someone else.
      await reply(`Số của ai người đó tự bốc cho công bằng nhé. Nhờ ${subject || "bạn ấy"} nhắc mình và gõ «chọn số» là có số ngay.`);
      return;
    }
    if (kind === "my_matches") {
      // «Trận của anh / của a / của tôi»: the sender, never a member named «toi».
      const own = !subject || /^(?:toi|minh|em|anh|chi|tui|tao|to|t|a|e|c|mk|mik|mih)$/.test(subject);
      await reply(await zaloMemberMatches(admin, own ? (profile?.is_active ? profile.full_name : selfName) : clubNameFromZaloAlias(subject!) ?? subject));
      return;
    }
    if (kind === "absent") {
      const { date, members } = await currentAttendance(admin);
      const names = members.filter(({ choice }) => choice === "absent").map(({ name }) => name);
      await reply(names.length ? `Buổi ${date}: ${names.length} người báo vắng:\n${names.map((name) => `• ${name}`).join("\n")}` : `Buổi ${date} chưa có ai báo vắng.`);
      return;
    }
    if (kind === "undrawn" || kind === "draw_list") {
      await reply(await drawStatusReply(admin, kind === "undrawn"));
      return;
    }
    if (kind === "drawn_number") {
      await reply(await drawnNumberReply(admin, subject ?? null, profile?.is_active ? profile.full_name : selfName));
      return;
    }
    if ((!link || !profile?.is_active) && (privateChat || kind === "checkin" || kind === "checkout" || kind === "draw")) {
      await reply(privateChat ? "Bạn cần liên kết với tài khoản CLB đang hoạt động. Nhắn mình chữ «liên kết» để lấy mã."
        : linkRefusal || await askWho(admin));
    } else if (context) {
      const answers = await competitionReply(admin, context, selfName);
      await rememberReadContext(admin, chatId, senderId, context);
      for (const answer of answers) await reply(answer);
    } else if (followup) {
      await reply("Bạn muốn xem lại mục nào theo mốc đó? Ví dụ «BXH tháng trước» hoặc «kết quả trận 4 tuần trước».");
    } else if (kind === "ranking_elo") {
      for (const answer of await competitionReply(admin, readContext("ranking", undefined, null, undefined)!, selfName)) await reply(answer);
      await reply(await zaloEloReply(admin, undefined, selfName));
    } else if (kind === "elo_ranking" || (kind === "member_elo" && subject)) {
      const currentOnly = !period || (period.unit === "day" && period.offset === 0);
      await reply(currentOnly ? await zaloEloReply(admin, subject, selfName) : "Trong nhóm mình tra ELO hiện tại. Bạn muốn xem ELO hiện tại của ai?");
    } else if (kind === "attending" || kind === "pending" || kind === "attendance_count") {
      if (period && !(period.unit === "week" && period.offset === 0) && !(period.unit === "day" && period.offset === 0)) {
        await reply("Trong nhóm mình tra được điểm danh của buổi tuần này. Bạn muốn xem ai chưa phản hồi hay số người đã xác nhận?");
      } else if (kind === "attendance_count") {
        const { date, members } = await currentAttendance(admin);
        const confirmed = members.filter(({ choice }) => choice === "attending").length;
        const absent = members.filter(({ choice }) => choice === "absent").length;
        await reply(`Buổi ${date}: ${confirmed} xác nhận có mặt · ${absent} báo vắng · ${members.length - confirmed - absent} chưa phản hồi.`);
      } else {
        for (const text of await attendanceList(admin, kind === "pending")) await reply(text);
      }
    } else if (kind === "draw" && link && profile?.is_active) {
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
      const date = targetSessionDateKey(now);
      const originalDate = rescheduledOriginalDateKey(date);
      const { data: sessions, error: sessionError } = await admin.from("play_sessions").select("id, session_date")
        .in("session_date", originalDate ? [date, originalDate] : [date]);
      if (sessionError) throw sessionError;
      const session = sessions?.find((row) => row.session_date === date) ?? sessions?.[0];
      if (!session) throw new ApiError(404, "Chưa mở chọn số cho buổi này.");
      const result = await drawMemberSlot(admin, link.member_id, profile.level, session.id);
      const name = profile.full_name || "Bạn";
      await reply(`${result.alreadyDrawn ? `${name} đã có số ${result.drawnNumber}.` : `${name} đã bốc được số ${result.drawnNumber}.`}`);
    } else if ((kind === "checkin" || kind === "checkout") && link && profile?.is_active) {
      if (typeof message.date !== "number" || Math.abs(Date.now() - message.date) > 5 * 60_000) return;
      const attending = kind === "checkin";
      const result = await saveCheckin(admin, link.member_id, profile.level, {
        attending,
        messageDate: new Date(message.date).toISOString(),
      });
      if ("superseded" in result) {
        await reply("Bạn đã phản hồi cho buổi này trong app hoặc qua bot.");
      } else {
        const { date, members } = await currentAttendance(admin);
        const confirmed = members.filter(({ choice }) => choice === "attending").length;
        const name = profile.full_name || "Bạn";
        // After the draw opened, numbers (and the schedule) were redone: say how, in the group too when asked in private.
        const change = await attendanceChangeText(admin, result.sessionId, name, attending, result).catch(() => null);
        await reply(change ?? (attending ? `Đã ghi nhận ${name} có mặt buổi ${date}. Hiện có ${confirmed} người xác nhận.`
          : `Đã ghi nhận ${name} báo vắng buổi ${date}. Nếu đổi ý, nhắc tên bot và gõ «điểm danh» nhé.`));
        if (change && privateChat) await postToClubGroup(change);
        if (result.mayCompleteCheckin) await announceCheckinComplete(admin, result.sessionId).catch((error) => console.error("Zalo: check-in announcement failed", error));
      }
    } else if (kind === "checkin" || kind === "checkout") {
      await reply(linkRefusal || await askWho(admin));
    } else if (aiEnabled()) {
      // Anything else: answered from the club's data in the club's voice, in the group as in a private chat.
      let answer: string;
      try {
        const askerName = profile?.is_active && profile.full_name ? profile.full_name : selfName ?? null;
        const [live, numbers, schedule, groupTalk] = await Promise.all([
          currentAttendance(admin),
          drawStatusReply(admin, false).catch(() => ""),
          zaloWeekScheduleText(admin, askerName),
          privateChat ? "" : recentGroupTalk(admin, chatId, senderId).catch(() => ""),
        ]);
        const namesFor = (choice: string) => live.members.filter((member) => member.choice === choice).map(({ name }) => name).join(", ") || "không có";
        const context = [
          askerName
            ? `BẠN BIẾT NGƯỜI ĐANG NHẮN: đó là ${askerName}, thành viên CLB (buổi tuần này: ${({ attending: "đã điểm danh đi", absent: "đã báo vắng" } as Record<string, string>)[live.members.find((member) => member.name === askerName)?.choice ?? ""] ?? "chưa điểm danh"}). Hỏi có nhớ / nhận ra / biết họ không thì trả lời là CÓ và gọi đúng tên ${askerName}.`
            : "Bạn CHƯA nhận ra người đang nhắn là thành viên nào. Nếu họ hỏi có nhớ / biết họ không thì nói vui là chưa nhận ra, và chỉ cách: " + (privateChat ? "nhắn chữ «liên kết», rồi nhập mã trong app (bấm avatar → Zalo)." : "nhắc bot và gõ «mình là» kèm tên trong app, bot sẽ nhớ luôn."),
          `Buổi chơi tuần này: ${live.date}. Trạng thái: ${live.status ?? "chưa tạo buổi"}.`,
          `Xác nhận có mặt: ${namesFor("attending")}.`,
          `Báo vắng: ${namesFor("absent")}.`,
          `Chưa phản hồi: ${namesFor("pending")}.`,
          numbers,
          schedule,
          groupTalk,
          "Hiểu ngữ cảnh: «trận N», «hôm nay», «tối nay», «tuần này», «lịch» không kèm ngày là buổi tuần này (lịch ở trên), kể cả trước khi buổi diễn ra; chỉ nói về buổi trước khi người hỏi nói rõ («tuần trước», «hôm 05/12»). Câu nói về một trận mà người hỏi có tên trong đó thì trả lời dưới góc nhìn của họ.",
          "Hỏi xác suất / tỉ lệ / kèo / cửa thắng các trận thì dùng dự đoán theo ELO trong lịch ở trên, và nêu rõ là ước tính theo ELO.",
          "Câu hỏi tiếp nối («thế còn Quý?», «trận sau thì sao?», «vậy à», «tại sao») thì dựa vào HỘI THOẠI phía trên để biết đang nói về gì.",
          "Không dùng markdown (không **in đậm**, không #, không bảng): Zalo hiển thị nguyên ký hiệu. Liệt kê thì dùng «•» hoặc gạch đầu dòng.",
          privateChat ? "" : "Đây là tin nhắn trong nhóm Zalo của CLB: trả lời ngắn gọn (tối đa khoảng 6 dòng), thân thiện.",
          "Chào hỏi, cảm ơn, trêu đùa, tán gẫu vui trong nhóm thì cứ đáp lại vui vẻ, dí dỏm như một thành viên của CLB (thay cho việc từ chối câu không liên quan); chỉ không bịa số liệu CLB và không bàn chuyện nhạy cảm.",
          "Xưng hô theo người nhắn: họ xưng «anh» / «chị» gọi bot là «em» thì bot xưng «em», gọi lại «anh» / «chị»; họ xưng «em» thì gọi họ là «em» hoặc tên. Không rõ thì xưng «mình», gọi «bạn» hoặc tên.",
          "Câu hỏi thăm, thả thính («em nhớ anh không», «khỏe không», «có yêu anh không»): đáp đúng câu đó trong 1–2 câu, dí dỏm, gọi tên người hỏi nếu biết; có thể khéo nhắc MỘT chi tiết thật của họ ở dữ liệu trên (phong độ, ELO, đã điểm danh buổi này chưa). TUYỆT ĐỐI không giới thiệu bản thân hay liệt kê bot làm được gì khi không ai hỏi.",
          "Bot làm được: điểm danh / báo vắng / bốc số cho chính người nhắn (bot nhận ra thành viên qua tên Zalo, không cần kết nối); tra BXH, ELO, kết quả và dự đoán trận, ai đã / chưa điểm danh, sân thi đấu (địa chỉ, link chỉ đường), thể lệ. Bot tự xác nhận điểm danh & mở chọn số khi cả CLB đã trả lời (từ 5 người đi). Admin và Sub-admin nhờ bot mở chọn số, «bốc số cho mọi người» (bốc luôn cho mọi người đi chưa có số), tạo lịch, nhập tỉ số («trận 3 21-15») và xóa tỉ số; riêng Admin nhờ bot chốt BXH. Bot tự báo trong nhóm khi đủ người điểm danh, khi mở chọn số, có lịch, nhập xong điểm, và nhắc lúc 9h sáng từ thứ Tư. Ngoài lệnh «bốc số cho mọi người» của Admin, bot không điểm danh / bốc số hộ từng người khác.",
          profile?.is_active && link ? `Người nhắn có vai trò ${effectiveMemberRole(profile.role, profile.description) === "admin" ? "Admin" : effectiveMemberRole(profile.role, profile.description) === "sub-admin" ? "Sub-admin" : "thành viên"} trong app.` : "",
          "Nếu người hỏi chưa liên kết, không suy đoán họ là thành viên nào.",
          "QUAN TRỌNG: trong câu trả lời này bạn KHÔNG làm được việc gì trong app (không điểm danh, không bốc số, không lưu tỉ số, không tạo lịch, không dời / hủy buổi, không chốt BXH). TUYỆT ĐỐI không nói là đã làm hay vừa làm những việc đó, không bịa số đã bốc hay tỉ số. Người nhắn nhờ làm một việc thì nói rõ là bot chưa làm, và chỉ câu lệnh đúng để nhắn lại (ví dụ «bốc số cho mọi người», «điểm danh», «trận 3 21-15», «tạo lịch»).",
        ].filter(Boolean).join("\n");
        ({ text: answer } = await askClub(admin, profile?.is_active && profile.full_name ? profile.full_name : (selfName ?? "thành viên chưa liên kết"), [
          ...history,
          { role: "user", content: question.slice(0, 1000) },
        ], context));
        // Answers that admit the app has no such data are kept for admins to look at.
        if (/(?:chưa|không) có (?:thông tin|dữ liệu|số liệu)|chưa (?:hiểu|rõ) (?:ý|câu)|không (?:hiểu|rõ) (?:ý|câu)/i.test(answer)) await logUnanswered(admin, question, "no_data", answer);
      } catch (error) {
        // Every AI model busy or too slow: the fixed answers may still cover it; otherwise say so (not «chưa bắt được ý»).
        console.error("Zalo club question failed", error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : "unknown");
        await logUnanswered(admin, question, "not_understood", `(AI không trả lời kịp: ${error instanceof Error ? error.name : "lỗi"})`);
        const fixed = await groupQuestion(admin, question).catch(() => [groupHelp]);
        answer = fixed[0] !== groupHelp ? fixed.join("\n\n") : "Mình đang hơi chậm, chưa trả lời kịp câu này. Bạn hỏi lại giúp mình sau ít phút nhé.";
      }
      answer = plainZaloText(answer);
      // The free answer never acts: one that says it did (drew, saved, checked in, scheduled, moved…) is not sent.
      if (claimsAction(answer)) {
        await logUnanswered(admin, question, "not_understood", `(AI nhận là đã làm, không gửi) ${answer.slice(0, 300)}`);
        answer = "Mình chưa làm gì cả: câu này mình chưa hiểu thành lệnh. Bạn nhắn lại đúng lệnh giúp mình nhé, ví dụ «điểm danh», «bốc số», «bốc số cho mọi người» (Admin / Sub-admin), «trận 3 21-15», «tạo lịch».";
      }
      await reply(answer.length > 2000 ? `${answer.slice(0, 1997)}...` : answer);
      // «Không phải, … mới đúng» right after an answer: the bot drafts a lesson from the correction, for the admin to approve.
      const plainQuestion = normalizeZaloText(question);
      if (history.some((turn) => turn.role === "assistant") && plainQuestion.split(" ").length >= 3
        && /^(?:sai|nham|khong phai|ko phai|k phai|khong dung|ko dung|chua dung|khong,|ko,)\b/.test(plainQuestion)) {
        try {
          const drafted = await draftCorrectionLesson([...history, { role: "user", content: question }]);
          if (drafted) {
            const last = history.findLast((turn) => turn.role === "user")?.content ?? "";
            await addLesson(admin, {
              text: drafted, source: "correction", approved: false,
              author: profile?.is_active && profile.full_name ? profile.full_name : guessedName ?? null,
              context: `Hỏi: ${last.slice(0, 200)} | Sửa: ${question.slice(0, 300)}`,
            });
          }
        } catch {
          // A lesson is a bonus: the answer has gone out already.
        }
      }
    } else if (!privateChat) {
      if (period) {
        await reply("Mình hiểu mốc thời gian, nhưng chưa rõ bạn muốn xem mục nào. Bạn hỏi cụ thể BXH, một trận đấu hoặc lịch chơi nhé.");
        return;
      }
      const answers = await groupQuestion(admin, question);
      if (answers[0] === groupHelp) await logUnanswered(admin, question, "not_understood");
      for (const answer of answers) await reply(answer);
    } else {
      await reply("Chức năng hỏi dữ liệu CLB đang tạm tắt. Bạn vẫn có thể hỏi ai đã hoặc chưa điểm danh.");
    }
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      await reply(error.message).catch(() => console.error("Could not send Zalo reply"));
    } else {
      console.error("Zalo message failed", error instanceof Error ? error.message : "unknown");
      await reply("Mình đang gặp trục trặc khi tra dữ liệu. Bạn thử lại sau ít phút nhé.").catch(() => {});
    }
  } finally {
    // The link code is never kept.
    if (sent.length && kind !== "link") await saveConversation(admin, chatId, senderId, [...history,
      { role: "user", content: question.slice(0, 500) },
      { role: "assistant", content: sent.join("\n").slice(0, 1500) },
    ], offer);
  }
}

/** Zalo shows text as it is: the model's markdown (**bold**, # headings, `code`, * bullets) becomes plain text. */
function plainZaloText(text: string) {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/^\s*[*-]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** What other members asked the bot in this group lately (and what it said), so «như anh Quý vừa hỏi» makes sense. */
async function recentGroupTalk(admin: ReturnType<typeof createSupabaseAdmin>, chatId: string, senderId: string) {
  const { data, error } = await admin.from("zalo_conversations").select("sender_id, turns, expires_at")
    .eq("chat_id", chatId).neq("sender_id", senderId).gt("expires_at", new Date(Date.now() + (CONVERSATION_MINUTES - 20) * 60_000).toISOString())
    .order("expires_at", { ascending: false }).limit(3);
  if (error || !data?.length) return "";
  const { data: links } = await admin.from("zalo_member_links").select("zalo_id, profiles!inner(full_name)").in("zalo_id", data.map((row) => row.sender_id));
  const nameOf = new Map((links ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return [row.zalo_id as string, String(profile?.full_name || "Một thành viên")];
  }));
  const lines = data.reverse().flatMap((row) => {
    const turns = (Array.isArray(row.turns) ? row.turns : []).filter((turn: { role?: string; content?: unknown }) =>
      (turn?.role === "user" || turn?.role === "assistant") && typeof turn.content === "string").slice(-2) as ChatTurn[];
    const who = nameOf.get(row.sender_id) ?? "Một thành viên";
    return turns.map((turn) => `${turn.role === "user" ? who : "Bot"}: ${turn.content.replace(/\s+/g, " ").slice(0, 200)}`);
  });
  return lines.length ? ["Trao đổi gần đây của người khác với bot trong nhóm (trong khoảng 20 phút; chỉ để hiểu ngữ cảnh, không trả lời lại):", ...lines].join("\n") : "";
}

// The last exchanges with this member in this chat (group and private chats are kept apart), for 30 minutes.
const CONVERSATION_TURNS = 8;
const CONVERSATION_MINUTES = 30;

// What the bot offers to do when it only guessed the wording, until the member answers «có» (10 minutes at most).
const OFFERED_KINDS = ["checkin", "checkout", "draw", "open_draw", "create_schedule"] as const;
type PendingAction = { kind: typeof OFFERED_KINDS[number]; at: number };
const OFFER_MINUTES = 10;

function offerText(kind: PendingAction["kind"], name: string, day: string) {
  switch (kind) {
    case "checkin": return `Mình hiểu là ${name} muốn điểm danh THAM GIA buổi ${day}, đúng không?`;
    case "checkout": return `Mình hiểu là ${name} muốn báo VẮNG (hủy điểm danh) buổi ${day}, đúng không?`;
    case "draw": return `Mình hiểu là ${name} muốn mình BỐC SỐ giúp cho buổi ${day}, đúng không?`;
    case "open_draw": return `Mình hiểu là ${name} muốn mình xác nhận điểm danh và MỞ CHỌN SỐ buổi ${day}, đúng không?`;
    case "create_schedule": return `Mình hiểu là ${name} muốn mình TẠO LỊCH THI ĐẤU buổi ${day}, đúng không?`;
  }
}

async function loadConversation(admin: ReturnType<typeof createSupabaseAdmin>, chatId: string, senderId: string): Promise<{ turns: ChatTurn[]; offered?: PendingAction }> {
  const { data, error } = await admin.from("zalo_conversations").select("turns")
    .eq("chat_id", chatId).eq("sender_id", senderId).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error || !Array.isArray(data?.turns)) return { turns: [] };
  // The offer is kept after the turns as { role: "offer", kind, at }; it never goes to the AI.
  const stored = data.turns.find((turn: { role?: unknown }) => turn?.role === "offer") as { kind?: unknown; at?: unknown } | undefined;
  const offered = stored && OFFERED_KINDS.includes(stored.kind as PendingAction["kind"]) && typeof stored.at === "number"
    && Date.now() - stored.at < OFFER_MINUTES * 60_000 ? { kind: stored.kind as PendingAction["kind"], at: stored.at } : undefined;
  return { offered, turns: data.turns.filter((turn: unknown): turn is ChatTurn => Boolean(turn) && typeof turn === "object"
    && ["user", "assistant"].includes((turn as ChatTurn).role) && typeof (turn as ChatTurn).content === "string").slice(-CONVERSATION_TURNS) };
}

async function saveConversation(admin: ReturnType<typeof createSupabaseAdmin>, chatId: string, senderId: string, turns: ChatTurn[], offer?: PendingAction) {
  const now = Date.now();
  const { error } = await admin.from("zalo_conversations").upsert({
    chat_id: chatId,
    sender_id: senderId,
    turns: [...turns.slice(-CONVERSATION_TURNS), ...(offer ? [{ role: "offer", ...offer }] : [])],
    expires_at: new Date(now + CONVERSATION_MINUTES * 60_000).toISOString(),
  });
  if (error) console.error("Could not remember Zalo conversation");
  // Housekeeping: conversations that ended long ago are removed instead of piling up.
  if (now % 20 === 0) await admin.from("zalo_conversations").delete().lt("expires_at", new Date(now).toISOString());
}

/** «@Tên Zalo» → the member's name in the app (linked members' Zalo names, then the confirmed list); other tags lose the @. */
async function resolveTags(admin: ReturnType<typeof createSupabaseAdmin>, text: string) {
  const { data } = await admin.from("zalo_member_links").select("display_name, profiles!inner(full_name, is_active)").not("display_name", "is", null);
  const pairs: [string, string][] = [...clubZaloAliases()];
  const { data: aliases } = await admin.from("zalo_name_aliases").select("zalo_name, profiles!inner(full_name, is_active)");
  for (const row of (aliases ?? []) as { zalo_name: string; profiles: unknown }[]) {
    const profile = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as { full_name?: string | null; is_active?: boolean } | null;
    if (profile?.is_active && profile.full_name) pairs.push([row.zalo_name, profile.full_name]);
  }
  for (const row of (data ?? []) as { display_name: string | null; profiles: unknown }[]) {
    const profile = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as { full_name?: string | null; is_active?: boolean } | null;
    if (row.display_name && profile?.is_active && profile.full_name) pairs.push([row.display_name, profile.full_name]);
  }
  let resolved = text.normalize("NFC");
  for (const [tag, name] of pairs.sort((a, b) => b[0].length - a[0].length)) {
    const escaped = tag.normalize("NFC").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (escaped) resolved = resolved.replace(new RegExp(`@${escaped}(?=$|[\\s,.?!:;])`, "giu"), name);
  }
  return resolved.replace(/@(?=\p{L})/gu, "");
}

/** A question the bot could not answer well, kept 30 days without who asked. Fine to fail before migration 025. */
async function logUnanswered(admin: ReturnType<typeof createSupabaseAdmin>, question: string, reason: "not_understood" | "no_data" | "reported_wrong", answer?: string) {
  const { error } = await admin.from("zalo_unanswered").insert({ question: question.slice(0, 500), reason, answer: answer?.slice(0, 500) ?? null });
  if (error) return;
  if (Math.random() < 0.1) await admin.from("zalo_unanswered").delete().lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).then(() => {}, () => {});
}

/** The app name a Zalo name belongs to: the confirmed list first, then the one active member whose name it is, or ends
 *  with ("Triệu Đình Quý" ↔ "Quý"), or contains as a whole. Nothing when it is not exactly one person. */
async function guessClubName(admin: ReturnType<typeof createSupabaseAdmin>, displayName: string) {
  const confirmed = clubNameFromZalo(displayName);
  if (confirmed) return confirmed;
  const plain = (name: string) => normalizeZaloText(name).replace(/[^a-z0-9 ]+/g, " ").trim().replace(/\s+/g, " ");
  const zalo = plain(displayName);
  if (zalo.length < 2) return undefined;
  const [{ data }, aliases] = await Promise.all([
    admin.from("profiles").select("full_name").eq("is_active", true),
    // Names the admin wrote down for members whose Zalo name is a handle ("Ciezarch"). Fine to fail before migration 026.
    admin.from("zalo_name_aliases").select("zalo_name, profiles!inner(full_name, is_active)").then((result) => result.data ?? [], () => []),
  ]);
  for (const row of aliases as { zalo_name: string; profiles: unknown }[]) {
    const profile = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as { full_name?: string | null; is_active?: boolean } | null;
    if (profile?.is_active && profile.full_name && plain(row.zalo_name) === zalo) return profile.full_name;
  }
  const names = (data ?? []).map((row) => String(row.full_name ?? "").trim()).filter(Boolean);
  const exact = names.filter((name) => plain(name) === zalo);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  // The app name as the last words ("Triệu Đình Quý" ↔ "Quý"), the other way round, then anywhere as whole words
  // ("Nam Văn" ↔ "Nam"), then glued to a one-word Zalo name ("nbphu" ↔ "Phú"). Each step only when it fits one member.
  const steps: ((app: string) => boolean)[] = [
    (app) => zalo.endsWith(` ${app}`) || app.endsWith(` ${zalo}`),
    (app) => ` ${zalo} `.includes(` ${app} `),
    (app) => !zalo.includes(" ") && app.length >= 3 && !app.includes(" ") && zalo.endsWith(app) && zalo.length > app.length,
  ];
  for (const step of steps) {
    const found = names.filter((name) => plain(name) && step(plain(name)));
    if (found.length === 1) return found[0];
    if (found.length > 1) return undefined;
  }
  return undefined;
}

/** Links this Zalo account to the one active member its Zalo name matches, the first time the bot recognises them.
 *  Not for the admin (who links with a code), nor for a member already linked to another account. */
async function linkByZaloName(admin: ReturnType<typeof createSupabaseAdmin>, senderId: string, name: string, displayName?: string) {
  const { data: members, error } = await admin.from("profiles").select("id, full_name, level, role, description, is_active")
    .eq("full_name", name).eq("is_active", true).limit(2);
  if (error) throw error;
  if (members?.length !== 1) return null;
  const [member] = members;
  // Already linked to another Zalo account (the admin, or a member who linked before): this account is not them.
  const { data: existing } = await admin.from("zalo_member_links").select("zalo_id").eq("member_id", member.id).maybeSingle();
  if (existing) {
    return { refused: `${member.full_name} đã kết nối Zalo bằng một tài khoản khác nên mình không làm thay được. Nếu đó là bạn, vào app bấm avatar → Zalo để kiểm tra.`, elsewhere: true };
  }
  if (effectiveMemberRole(member.role, member.description) === "admin") {
    return { refused: "Tài khoản Admin cần kết nối Zalo bằng mã: nhắn riêng cho mình chữ «liên kết» rồi nhập mã trong app.", elsewhere: false };
  }
  const { error: insertError } = await admin.from("zalo_member_links").insert({ zalo_id: senderId, member_id: member.id, display_name: displayName?.slice(0, 100) ?? null });
  if (insertError?.code === "23505") {
    return { refused: `${member.full_name} đã kết nối Zalo bằng một tài khoản khác nên mình không làm thay được. Nếu đó là bạn, vào app bấm avatar → Zalo để kiểm tra.`, elsewhere: true };
  }
  if (insertError) throw insertError;
  return { link: { member_id: member.id, profiles: [member] }, profile: member };
}

/** Active members no Zalo account is linked to yet (Admin and Sub-admin link with a code, so are not offered here). */
async function unlinkedMembers(admin: ReturnType<typeof createSupabaseAdmin>) {
  const [{ data: people, error }, { data: links, error: linksError }] = await Promise.all([
    admin.from("profiles").select("id, full_name, role, description").eq("is_active", true),
    admin.from("zalo_member_links").select("member_id"),
  ]);
  if (error) throw error;
  if (linksError) throw linksError;
  const linked = new Set((links ?? []).map((row) => row.member_id));
  return (people ?? []).filter((person) => !linked.has(person.id) && effectiveMemberRole(person.role, person.description) === "member")
    .map((person) => String(person.full_name ?? "").trim()).filter(Boolean);
}

/** Who «bốc số giúp X» is for: "self" for the sender's own name, the member's name, or null when X is not a member. */
async function drawOtherTarget(admin: ReturnType<typeof createSupabaseAdmin>, subject: string | undefined, sender: string | null | undefined) {
  if (!subject) return null;
  const { data, error } = await admin.from("profiles").select("full_name").eq("is_active", true);
  if (error) throw error;
  const names = (data ?? []).map((row) => ({ name: String(row.full_name ?? "").trim() })).filter(({ name }) => name);
  const wanted = clubNameFromZaloAlias(subject) ?? subject;
  const name = pickByName(names, wanted)[0]?.name;
  if (!name) return null;
  return sender && normalizeZaloText(sender) === normalizeZaloText(name) ? "self" : name;
}

async function askWho(admin: ReturnType<typeof createSupabaseAdmin>) {
  const names = await unlinkedMembers(admin);
  return names.length
    ? `Tên Zalo này mình chưa nhận ra là ai. Bạn là ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} hay ${names.at(-1)}`}? Nhắc mình và gõ «mình là ${names[0]}» (đúng tên bạn) là mình nhớ luôn.`
    : "Tên Zalo này mình chưa nhận ra là ai, mà mọi thành viên đều đã kết nối Zalo rồi. Bạn nhờ Admin kiểm tra giúp nhé.";
}

const linkedNote = (name: string) => `\n(Mình đã tự kết nối Zalo này với ${name} trong app. Nếu nhầm người, vào app bấm avatar → Zalo → Hủy kết nối.)`;

/** This week's session row (the one the app's home shows). */
async function thisWeekSession(admin: ReturnType<typeof createSupabaseAdmin>) {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const date = normalizeSessionDateKey(targetSessionDateKey(now));
  const originalDate = rescheduledOriginalDateKey(date);
  const { data: sessions, error } = await admin.from("play_sessions").select("id, session_date, status")
    .in("session_date", originalDate ? [date, originalDate] : [date]);
  if (error) throw error;
  return sessions?.find((row) => row.session_date === date) ?? sessions?.[0] ?? null;
}

/** The month «chốt BXH» means: the one named («tháng 11», the latest such month up to now), else the open one (the newest
 *  month with a ranking, since a closed month always has the next month's ranking after it). */
async function monthToClose(admin: ReturnType<typeof createSupabaseAdmin>, monthNo?: number) {
  if (monthNo) {
    const [year, month] = zaloToday().split("-").map(Number);
    return `${monthNo <= month ? year : year - 1}-${String(monthNo).padStart(2, "0")}-01`;
  }
  const { data, error } = await admin.from("monthly_results").select("month").order("month", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data?.month as string | undefined;
}

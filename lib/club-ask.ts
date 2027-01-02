// "Hỏi AI": members ask about the club in their own words. The club is small (tens of sessions, a few hundred matches),
// so every question carries all of it as plain text, with the totals already worked out in code (lib/stats.js), so the
// model looks numbers up instead of adding them. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatWithAI, type ChatTurn } from "@/lib/ai-writer";
import { APP_GUIDE } from "@/lib/app-guide";
import { clubLookups } from "@/lib/club-lookup";
import { lessonsText } from "@/lib/zalo-lessons";
import { CLUB_RULES } from "@/lib/club-rules";
import { formProfile } from "@/lib/form-profile";
import { analyze, pointDiff, winRate } from "@/lib/stats";
import { venueFacts } from "@/lib/venue-server";
import { loadStatsPayload } from "@/lib/stats-server";

type Payload = Awaited<ReturnType<typeof loadStatsPayload>>;
type MonthRow = { month: string; member_id: string; rank: number; total_points: number; points_for: number; points_against: number; point_diff: number; matches_played: number };
type Tally = { m: number; w: number; pf: number; pa: number };

const pct = (x: Tally) => `${Math.round(winRate(x) * 100)}%`;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const vnDate = (key: string) => key.split("-").reverse().join("/");

function clubData(data: Payload, months: MonthRow[], today: string) {
  const name = (id: string) => data.members.find((m) => m.id === id)?.name ?? "?";
  const st = analyze(data.matches) as unknown as { person: Record<string, Tally & { bestStreak: number; current?: { won: boolean; n: number } }>; pair: Record<string, Tally & { ids: string[] }>; h2h: Record<string, Record<string, Tally>> };
  const lines: string[] = [`Hôm nay: ${vnDate(today)}.`];

  const ranked = data.members.filter((m) => m.active).sort((a, b) => b.elo - a.elo);
  lines.push("", "THÀNH VIÊN (xếp theo ELO hiện tại; Level hiện tại; tổng mọi trận đã đấu):");
  ranked.forEach((m, index) => {
    const p = st.person[m.id];
    const record = p ? `${p.m} trận, ${p.w} thắng ${p.m - p.w} thua (${pct(p)}), hiệu số ${signed(pointDiff(p))}, chuỗi thắng dài nhất ${p.bestStreak}${p.current ? `, đang ${p.current.won ? "thắng" : "thua"} ${p.current.n} trận liền` : ""}` : "chưa đấu trận nào";
    lines.push(`${index + 1}. ${m.name}: ELO ${Math.round(m.elo)}, Level ${m.level}; ${record}`);
  });

  // The patterns Hồ sơ phong độ names for each member: the only strengths and weaknesses the answer may state.
  const patterns = ranked.flatMap((m) => (formProfile(data.matches, m.id)?.portrait ?? []).map((f) => `${m.name} · ${f.title} (${f.level === "sure" ? "rõ ràng" : "có dấu hiệu"}): ${f.text}`));
  lines.push("", "HỒ SƠ PHONG ĐỘ (điểm mạnh, điểm yếu đã được số liệu chứng minh; người không có tên ở đây là chưa có quy luật nào đủ rõ):", ...(patterns.length ? patterns : ["(chưa ai có quy luật đủ rõ)"]));

  lines.push("", "CẶP ĐỒNG ĐỘI (cùng đội; trận, thắng, tỉ lệ, hiệu số):");
  Object.values(st.pair).sort((a, b) => b.m - a.m).forEach((q) => lines.push(`${name(q.ids[0])} + ${name(q.ids[1])}: ${q.m} trận, ${q.w} thắng (${pct(q)}), ${signed(pointDiff(q))}`));

  lines.push("", "ĐỐI ĐẦU (A gặp B ở hai đội khác nhau; số trận, A thắng, tỉ lệ của A):");
  Object.entries(st.h2h).forEach(([a, rivals]) => Object.entries(rivals).forEach(([b, x]) => { if (a < b) lines.push(`${name(a)} vs ${name(b)}: ${x.m} trận, ${name(a)} thắng ${x.w} (${pct(x)})`); }));

  // Months: the stored ranking (final once the month is closed, i.e. the month after it has rows).
  const byMonth = new Map<string, MonthRow[]>();
  months.forEach((row) => byMonth.set(row.month, [...(byMonth.get(row.month) ?? []), row]));
  const keys = [...byMonth.keys()].sort();
  lines.push("", "BXH THÁNG (điểm thưởng: thắng +1; xếp theo điểm, hiệu số, điểm thắng, ít trận hơn):");
  keys.forEach((key) => {
    const rows = (byMonth.get(key) ?? []).filter((row) => row.matches_played > 0)
      .sort((a, b) => b.total_points - a.total_points || b.point_diff - a.point_diff || b.points_for - a.points_for || a.matches_played - b.matches_played);
    if (!rows.length) return;
    const closed = keys.includes(nextMonth(key));
    lines.push(`Tháng ${Number(key.slice(5, 7))}/${key.slice(0, 4)} (${closed ? "đã chốt" : "đang diễn ra"}):`);
    rows.forEach((row, index) => lines.push(`  ${index + 1}. ${name(row.member_id)}: ${row.total_points} điểm, ${row.matches_played} trận, điểm thắng ${row.points_for}, điểm thua ${row.points_against}, hiệu số ${signed(row.point_diff)}`));
  });

  lines.push("", "CÁC BUỔI VÀ TỪNG TRẬN (ngày; người có mặt; trận số: đội A tỉ số đội B):");
  (data.sessions as { date: string; present: string[] }[]).forEach((session) => {
    lines.push(`${vnDate(session.date)} — có mặt: ${session.present.map(name).join(", ")}`);
    (data.matches as { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number }[]).filter((m) => m.date === session.date).forEach((m) => lines.push(`  #${m.no}: ${m.a.map(name).join(" + ")} ${m.sa}-${m.sb} ${m.b.map(name).join(" + ")}`));
  });
  return lines.join("\n");
}

function nextMonth(key: string) {
  const [year, month] = key.split("-").map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

const SYSTEM_PROMPT = `Bạn là trợ lý của CLB cầu lông "Anh Em IT", trả lời câu hỏi của thành viên trong app của CLB.

Cách trả lời:
- Tiếng Việt theo giọng văn của CLB ở trên (vui, tếu nhưng trả lời đúng trọng tâm), ngắn gọn: thường 1–4 câu; khi cần liệt kê thì dùng danh sách gạch đầu dòng ngắn. Không dùng tiêu đề, không bảng.
- Hỏi BXH, bảng ELO hay một danh sách thành viên thì liệt kê ĐỦ mọi thành viên có trong dữ liệu, đúng thứ tự, không chỉ top 3 hay top 5 (trừ khi người hỏi nói rõ chỉ muốn top).
- Chỉ dựa vào THỂ LỆ và DỮ LIỆU CLB bên dưới. Có mục KẾT QUẢ TRA CỨU CHÍNH XÁC thì dùng số liệu ở đó trước tiên (code đã tính đúng cho câu hỏi này). Sau đó ưu tiên các con số đã tính sẵn (tổng, cặp đồng đội, đối đầu, BXH tháng) thay vì tự cộng lại từ danh sách trận.
- Khi phải tự đếm từ danh sách trận, đếm cẩn thận và nói rõ là số đếm từ các trận đã lưu.
- Hỏi ai mạnh/yếu ở đâu, đánh thế nào, nên cải thiện gì: chỉ nói điểm mạnh, điểm yếu có trong HỒ SƠ PHONG ĐỘ (kèm con số), còn lại chỉ kể thành tích; nói rõ app chỉ có tỉ số nên không nhận xét được kỹ thuật.
- Không có trong dữ liệu thì nói thẳng là app chưa có thông tin đó; không đoán, không bịa.
- Câu hỏi không liên quan đến CLB hay cầu lông thì từ chối nhẹ nhàng và gợi ý hỏi về CLB.
- "Tôi", "mình", "em" là người đang hỏi, có tên ở dòng NGƯỜI HỎI.
- Câu hỏi mơ hồ (không rõ hỏi về ai, trận nào, tháng nào, hay có thể hiểu theo hai cách khác hẳn nhau) thì hỏi lại MỘT câu ngắn, nêu các cách hiểu để người hỏi chọn, thay vì đoán. Hiểu được rõ thì trả lời luôn, không hỏi lại thừa.
- Hỏi về cách dùng app (nút ở đâu, làm sao để…, bấm gì) thì dựa vào HƯỚNG DẪN APP: chỉ rõ đường bấm và ai được làm; nếu bot Zalo làm hộ được thì nói luôn câu cần nhắn cho bot.`;

/** Answers a member's question, given the conversation so far (last turn = the question). */
export async function askClub(admin: SupabaseClient, asker: string, turns: ChatTurn[], liveContext?: string) {
  const [data, months] = await Promise.all([
    loadStatsPayload(admin),
    admin.from("monthly_results").select("month, member_id, rank, total_points, points_for, points_against, point_diff, matches_played").then(({ data: rows, error }) => {
      if (error) throw error;
      return (rows || []) as MonthRow[];
    }),
  ]);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  // First the exact figures this question needs (worked out in code), then the answer written from them.
  const [lookups, lessons, venue] = await Promise.all([clubLookups(data, turns, asker, today), lessonsText(admin).catch(() => ""), venueFacts(admin).catch(() => "")]);
  const system = `${SYSTEM_PROMPT}\n\nNGƯỜI HỎI: ${asker}\n\n${CLUB_RULES}\n\n${APP_GUIDE}\n\nDỮ LIỆU CLB:\n${clubData(data, months, today)}${venue ? `\n\n${venue}` : ""}${lessons ? `\n\n${lessons}` : ""}${liveContext ? `\n\nĐIỂM DANH HIỆN TẠI:\n${liveContext}` : ""}${lookups ? `\n\nKẾT QUẢ TRA CỨU CHÍNH XÁC CHO CÂU HỎI NÀY:\n${lookups}` : ""}`;
  // A long context, thought through on the first try (22 s), then 16 s for each fallback: within the 90 s of /api/ask.
  return chatWithAI(system, turns, { timeoutMs: 16_000, deeper: true });
}

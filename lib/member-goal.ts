// Personal monthly goals (public.member_goals, migration 022): the goal, how far along it is (worked out from the stats
// payload), and a short AI comment on the progress (ai_notes "goal:<month>:<member id>"). Partners are drawn at random,
// so the comment never advises who to pair with. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureNote, isMissingNotesTable } from "@/lib/ai-notes";
import { ELO_LEVEL_ONE_SIZE } from "@/lib/elo/constants";
import { dateKey, sessionDatesOfMonth } from "@/lib/session-dates";
import { loadStatsPayload } from "@/lib/stats-server";

export const GOAL_KINDS = ["elo", "level1", "wins", "winrate", "attendance"] as const;
export type GoalKind = typeof GOAL_KINDS[number];
type StatMatch = { date: string; a: string[]; b: string[]; sa: number; sb: number };

export const isMissingGoalsTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("member_goals"));

// About what one win is worth in ELO between even teams (2 × K × 0.5, split between the two partners).
const ELO_PER_WIN = 16;

const SYSTEM_PROMPT = `Bạn là huấn luyện viên vui tính của CLB cầu lông "Anh Em IT" (đánh đôi mỗi thứ Bảy).
Bạn viết 1–2 câu nhận xét tiến độ MỤC TIÊU THÁNG của một thành viên, nói thẳng với người đó (xưng "bạn").

Cách viết:
- Theo giọng văn của CLB ở trên; dưới 50 chữ; không markdown; tối đa 1 emoji.
- Nói đang ở đâu so với mục tiêu và còn cần gì (dùng số trong dữ liệu, ví dụ "cần thắng thêm khoảng N trận", "còn N buổi"); đã đạt thì chúc mừng; khó đạt thì động viên.
- Đồng đội và đối thủ được bốc ngẫu nhiên: TUYỆT ĐỐI không khuyên đánh cặp với ai hay chọn đối thủ nào.
- Chỉ dùng con số có trong dữ liệu.

Chỉ trả về câu nhận xét.`;

const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
export const currentGoalMonth = () => `${vnToday().slice(0, 7)}-01`;

/** The goal of `memberId` for the month in progress with its progress, or null when none is set. */
export async function memberGoal(admin: SupabaseClient, memberId: string) {
  const month = currentGoalMonth();
  const { data: goal, error } = await admin.from("member_goals").select("kind, target").eq("member_id", memberId).eq("month", month).maybeSingle();
  if (error) {
    if (isMissingGoalsTable(error)) return { month, goal: null, missingTable: true as const };
    throw error;
  }
  if (!goal) return { month, goal: null };
  const kind = goal.kind as GoalKind;
  const target = goal.target === null ? null : Number(goal.target);

  const data = await loadStatsPayload(admin);
  const member = data.members.find((m) => m.id === memberId);
  if (!member) return { month, goal: null };
  const today = vnToday();
  const [year, monthIndex] = month.split("-").map(Number);
  const sessionsLeft = sessionDatesOfMonth(new Date(year, monthIndex - 1, 1)).map(dateKey)
    .filter((key) => key >= today && !(data.sessions as { date: string }[]).some((s) => s.date === key)).length;
  const inMonth = (data.matches as StatMatch[]).filter((m) => m.date.startsWith(month.slice(0, 7)) && (m.a.includes(memberId) || m.b.includes(memberId)));
  const wins = inMonth.filter((m) => (m.a.includes(memberId) ? m.sa > m.sb : m.sb > m.sa)).length;
  const came = (data.sessions as { date: string; present: string[] }[]).filter((s) => s.date.startsWith(month.slice(0, 7)) && s.present.includes(memberId)).length;
  const ranked = data.members.filter((m) => m.active).sort((x, y) => y.elo - x.elo);
  const rank = ranked.findIndex((m) => m.id === memberId) + 1;
  const elo = Math.round(member.elo);

  let current = 0, goalValue = target ?? 0, done = false, detail = "";
  if (kind === "elo") {
    current = elo;
    done = elo >= goalValue;
    const gap = Math.max(0, goalValue - elo);
    detail = done ? `Đã đạt: ELO ${elo}` : `ELO ${elo} / ${goalValue} · còn ${gap} ELO, khoảng ${Math.ceil(gap / ELO_PER_WIN)} trận thắng`;
  } else if (kind === "level1") {
    current = rank;
    goalValue = ELO_LEVEL_ONE_SIZE;
    done = rank > 0 && rank <= ELO_LEVEL_ONE_SIZE;
    const sixth = ranked[ELO_LEVEL_ONE_SIZE - 1];
    const gap = sixth ? Math.max(0, Math.round(sixth.elo) - elo + 1) : 0;
    detail = done ? `Đang hạng ${rank} ELO, trong top ${ELO_LEVEL_ONE_SIZE}` : `Hạng ${rank} ELO · cần vượt hạng ${ELO_LEVEL_ONE_SIZE} (${Math.round(sixth?.elo ?? 0)}): còn ${gap} ELO, khoảng ${Math.ceil(gap / ELO_PER_WIN)} trận thắng`;
  } else if (kind === "wins") {
    current = wins;
    done = wins >= goalValue;
    detail = `${wins}/${goalValue} trận thắng trong tháng${done ? "" : ` · còn ${goalValue - wins} trận, ${sessionsLeft} buổi nữa`}`;
  } else if (kind === "winrate") {
    const rate = inMonth.length ? Math.round((wins / inMonth.length) * 100) : 0;
    current = rate;
    done = inMonth.length >= 4 && rate >= goalValue;
    detail = `Tỉ lệ thắng tháng ${rate}% (${wins}/${inMonth.length}) / mục tiêu ${goalValue}%`;
  } else {
    current = came;
    done = came >= goalValue;
    detail = `${came}/${goalValue} buổi${done ? "" : ` · còn ${sessionsLeft} buổi trong tháng`}`;
  }
  const progress = kind === "level1"
    ? (done ? 1 : Math.max(0, Math.min(0.95, 1 - (rank - ELO_LEVEL_ONE_SIZE) / Math.max(1, ranked.length - ELO_LEVEL_ONE_SIZE))))
    : goalValue > 0 ? Math.max(0, Math.min(1, current / goalValue)) : 0;
  return { month, goal: { kind, target, current, goalValue, done, detail, progress, sessionsLeft, name: member.name } };
}

type GoalState = NonNullable<Awaited<ReturnType<typeof memberGoal>>["goal"]>;

const noteKey = (month: string, memberId: string) => `goal:${month}:${memberId}`;

export async function storedGoalNote(admin: SupabaseClient, month: string, memberId: string) {
  const { data, error } = await admin.from("ai_notes").select("content").eq("key", noteKey(month, memberId)).maybeSingle();
  if (error && !isMissingNotesTable(error)) throw error;
  return (data as { content: string } | null)?.content || null;
}

/** The comment follows the progress: rewritten when the numbers move. */
export async function ensureGoalNote(admin: SupabaseClient, month: string, memberId: string, goal: GoalState) {
  const note = await ensureNote(admin, noteKey(month, memberId), JSON.stringify([goal.kind, goal.goalValue, goal.current, goal.done, goal.sessionsLeft]), {
    system: SYSTEM_PROMPT,
    user: `Mục tiêu tháng (JSON; kind: elo = đạt mốc ELO, level1 = vào top ${ELO_LEVEL_ONE_SIZE} ELO, wins = số trận thắng trong tháng, winrate = tỉ lệ thắng tháng, attendance = số buổi đi; detail là tiến độ đã tính):\n${JSON.stringify({ name: goal.name, kind: goal.kind, target: goal.goalValue, current: goal.current, done: goal.done, sessionsLeft: goal.sessionsLeft, detail: goal.detail })}\n\nViết câu nhận xét tiến độ.`,
  });
  return note?.content || null;
}

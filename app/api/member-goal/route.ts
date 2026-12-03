import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { currentGoalMonth, ensureGoalNote, GOAL_KINDS, type GoalKind, isMissingGoalsTable, memberGoal, storedGoalNote } from "@/lib/member-goal";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
// Sensible ranges per kind; level1 has no target.
const TARGET_RANGE: Record<GoalKind, [number, number] | null> = { elo: [100, 3000], level1: null, wins: [1, 40], winrate: [1, 100], attendance: [1, 6] };

// GET /api/member-goal?memberId=…[&note=1] — anyone signed in: a member's goal this month and its progress; with note=1
// the AI comment is written (or brought up to date) too.
export async function GET(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const url = new URL(request.url);
    const memberId = url.searchParams.get("memberId");
    if (!isId(memberId)) return Response.json({ error: "Thành viên không hợp lệ." }, { status: 400 });
    const state = await memberGoal(admin, memberId);
    if (!state.goal) return Response.json({ ok: true, month: state.month, goal: null, missingTable: "missingTable" in state });
    const note = url.searchParams.get("note") === "1" && aiEnabled()
      ? await ensureGoalNote(admin, state.month, memberId, state.goal)
      : await storedGoalNote(admin, state.month, memberId);
    return Response.json({ ok: true, month: state.month, goal: state.goal, note });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải.", busy: true }, { status: 503 });
    return jsonError(error);
  }
}

// PUT /api/member-goal { kind, target? } — set (or change) your own goal for the month in progress.
export async function PUT(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { kind?: unknown; target?: unknown };
    const kind = GOAL_KINDS.find((item) => item === body.kind);
    if (!kind) return Response.json({ error: "Chọn loại mục tiêu." }, { status: 400 });
    const range = TARGET_RANGE[kind];
    const target = range ? Number(body.target) : null;
    if (range && (!Number.isFinite(target) || target! < range[0] || target! > range[1])) return Response.json({ error: `Mục tiêu cần trong khoảng ${range[0]}–${range[1]}.` }, { status: 400 });
    const { error } = await admin.from("member_goals").upsert({ member_id: profile.id, month: currentGoalMonth(), kind, target: target === null ? null : Math.round(target), updated_at: new Date().toISOString() }, { onConflict: "member_id,month" });
    if (error) {
      if (isMissingGoalsTable(error)) return Response.json({ error: "Bảng mục tiêu chưa được tạo (migration 022)." }, { status: 400 });
      throw error;
    }
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

// DELETE /api/member-goal — remove your own goal for the month in progress.
export async function DELETE(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    const { error } = await admin.from("member_goals").delete().eq("member_id", profile.id).eq("month", currentGoalMonth());
    if (error && !isMissingGoalsTable(error)) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

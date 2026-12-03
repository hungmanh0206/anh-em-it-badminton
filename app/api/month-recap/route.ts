import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { dismissMonthRecap, ensureMonthRecap } from "@/lib/month-recap";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
// Writing a summary is one short model call (with fallbacks); this leaves room for a slow one.
export const maxDuration = 60;

const isMonthKey = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-01$/.test(value);

// POST /api/month-recap { month } — any signed-in member: write (or rewrite) the AI summary of a closed month now.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    if (!aiEnabled()) return Response.json({ error: "Tổng kết tháng chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { month?: string };
    if (!isMonthKey(body.month)) return Response.json({ error: "Tháng không hợp lệ." }, { status: 400 });
    const recap = await ensureMonthRecap(admin, body.month, { force: true });
    if (!recap?.content) return Response.json({ error: "Tháng này chưa chốt BXH, hoặc bảng tổng kết chưa được tạo (migration 018)." }, { status: 400 });
    return Response.json({ ok: true, content: recap.content, generatedAt: recap.generated_at });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải. Đêm nay hệ thống sẽ tự tổng kết lại, hoặc bạn thử lại sau ít phút nhé." }, { status: 503 });
    return jsonError(error);
  }
}

// DELETE /api/month-recap { month } — any signed-in member: remove the summary; it is not written again on its own.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { month?: string };
    if (!isMonthKey(body.month)) return Response.json({ error: "Tháng không hợp lệ." }, { status: 400 });
    await dismissMonthRecap(admin, body.month);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

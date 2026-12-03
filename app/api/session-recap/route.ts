import { dismissSessionRecap, ensureSessionRecap, recapEnabled, RecapBusyError } from "@/lib/session-recap";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
// Writing a recap is one short model call; this leaves room for a slow one.
export const maxDuration = 60;

// POST /api/session-recap { sessionId } — any signed-in member: write (or rewrite) the AI review of a completed session now,
// including one that was removed. Members read reviews straight from the table.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    if (!recapEnabled()) return Response.json({ error: "Đánh giá buổi đấu chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { sessionId?: string };
    if (!body.sessionId) return Response.json({ error: "Thiếu buổi chơi." }, { status: 400 });
    const recap = await ensureSessionRecap(admin, body.sessionId, { force: true });
    if (!recap?.content) return Response.json({ error: "Buổi này chưa nhập đủ điểm, hoặc bảng đánh giá chưa được tạo (migration 017)." }, { status: 400 });
    return Response.json({ ok: true, content: recap.content, generatedAt: recap.generated_at });
  } catch (error) {
    if (error instanceof RecapBusyError) return Response.json({ error: "AI đang quá tải. Đêm nay hệ thống sẽ tự đánh giá lại, hoặc bạn thử lại sau ít phút nhé." }, { status: 503 });
    return jsonError(error);
  }
}

// DELETE /api/session-recap { sessionId } — any signed-in member: remove the review; it is not written again on its own
// until a score of the session changes.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { sessionId?: string };
    if (!body.sessionId) return Response.json({ error: "Thiếu buổi chơi." }, { status: 400 });
    await dismissSessionRecap(admin, body.sessionId);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { dismissMemberRecap, ensureMemberRecap } from "@/lib/member-recap";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
// Writing a comment is one short model call (with fallbacks); this leaves room for a slow one.
export const maxDuration = 60;

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

// POST /api/member-recap { memberId, force? } — any signed-in member. Without `force` (the page opening) it writes the
// comment only when there is none yet or the member's results changed; with `force` (the button) it always rewrites.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    if (!aiEnabled()) return Response.json({ error: "Nhận xét phong độ chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { memberId?: string; force?: boolean };
    if (!isId(body.memberId)) return Response.json({ error: "Thành viên không hợp lệ." }, { status: 400 });
    const recap = await ensureMemberRecap(admin, body.memberId, { force: Boolean(body.force) });
    if (!recap) return Response.json({ error: "Thành viên này chưa có trận nào, hoặc bảng nhận xét chưa được tạo (migration 019)." }, { status: 400 });
    if (body.force && !recap.content) return Response.json({ error: "Chưa nhận xét được, thử lại sau nhé." }, { status: 500 });
    return Response.json({ ok: true, content: recap.content, generatedAt: recap.generated_at });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn thử lại sau ít phút nhé.", busy: true }, { status: 503 });
    return jsonError(error);
  }
}

// DELETE /api/member-recap { memberId } — any signed-in member: remove the comment; it is not written again on its own
// until the member's results change.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { memberId?: string };
    if (!isId(body.memberId)) return Response.json({ error: "Thành viên không hợp lệ." }, { status: 400 });
    await dismissMemberRecap(admin, body.memberId);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

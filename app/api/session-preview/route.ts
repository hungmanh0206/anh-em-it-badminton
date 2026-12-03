import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { dismissSessionPreview, ensureSessionPreview, type LineupMatch } from "@/lib/session-preview";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
const isPair = (value: unknown): value is [string, string] => Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string" && item.length > 0 && item.length < 80);
const readLineup = (value: unknown): LineupMatch[] | null => {
  if (!Array.isArray(value) || !value.length || value.length > 30) return null;
  const lineup = value.map((match) => (match && isPair(match.a) && isPair(match.b) ? { a: match.a, b: match.b } : null));
  return lineup.every(Boolean) ? lineup as LineupMatch[] : null;
};

// POST /api/session-preview { sessionId, lineup: [{ a: [username, username], b: [...] }], force? } — any signed-in
// member. Without `force` (the step opening) it writes the preview only when there is none yet or the line-up changed.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    if (!aiEnabled()) return Response.json({ error: "Nhận định chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { sessionId?: unknown; lineup?: unknown; force?: unknown };
    const lineup = readLineup(body.lineup);
    if (!isId(body.sessionId) || !lineup) return Response.json({ error: "Lịch thi đấu chưa đủ để nhận định." }, { status: 400 });
    const note = await ensureSessionPreview(admin, body.sessionId, lineup, { force: body.force === true });
    if (!note) return Response.json({ error: "Chưa nhận định được: lịch có người lạ, hoặc bảng nhận định chưa được tạo (migration 021)." }, { status: 400 });
    if (body.force === true && !note.content) return Response.json({ error: "Chưa nhận định được, thử lại sau nhé." }, { status: 500 });
    return Response.json({ ok: true, content: note.content });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn thử lại sau ít phút nhé.", busy: true }, { status: 503 });
    return jsonError(error);
  }
}

// DELETE /api/session-preview { sessionId, lineup } — any signed-in member: remove the preview; it is not written again
// on its own unless the line-up changes.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { sessionId?: unknown; lineup?: unknown };
    const lineup = readLineup(body.lineup);
    if (!isId(body.sessionId) || !lineup) return Response.json({ error: "Thiếu buổi chơi." }, { status: 400 });
    await dismissSessionPreview(admin, body.sessionId, lineup);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

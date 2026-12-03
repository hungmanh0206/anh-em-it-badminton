import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { matchInsight } from "@/lib/match-insight";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
const isPair = (value: unknown): value is [string, string] => Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string" && item.length > 0 && item.length < 80);

// POST /api/match-insight { sessionId, a: [username, username], b: [...], predict? } — any signed-in member, when a
// match row is expanded: the facts at once; with `predict` (a match not played yet) the AI prediction too.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { sessionId?: unknown; a?: unknown; b?: unknown; predict?: unknown };
    if (!isId(body.sessionId) || !isPair(body.a) || !isPair(body.b)) return Response.json({ error: "Thiếu thông tin trận." }, { status: 400 });
    const insight = await matchInsight(admin, { sessionId: body.sessionId, a: body.a, b: body.b }, { predict: body.predict === true && aiEnabled() });
    if (!insight) return Response.json({ error: "Trận này có người chưa có trong CLB." }, { status: 400 });
    return Response.json({ ok: true, insight });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn thử lại sau ít phút nhé.", busy: true }, { status: 503 });
    return jsonError(error);
  }
}

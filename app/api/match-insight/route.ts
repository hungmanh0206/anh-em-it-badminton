import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { matchInsight } from "@/lib/match-insight";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
const isPair = (value: unknown): value is [string, string] => Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "string" && item.length > 0 && item.length < 80);

// POST /api/match-insight { sessionId, matchNo, a: [username, username], b: [...], mode? } — any signed-in member, when a
// match row is expanded: the facts at once; mode "predict" (not played yet) adds the AI's guess, mode "result" (score
// saved) the AI's congratulations and comfort.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { sessionId?: unknown; a?: unknown; b?: unknown; matchNo?: unknown; mode?: unknown };
    if (!isId(body.sessionId) || !isPair(body.a) || !isPair(body.b)) return Response.json({ error: "Thiếu thông tin trận." }, { status: 400 });
    const matchNo = Number.isInteger(body.matchNo) && Number(body.matchNo) > 0 ? Number(body.matchNo) : undefined;
    const mode = aiEnabled() && (body.mode === "predict" || body.mode === "result") ? body.mode : "none";
    const insight = await matchInsight(admin, { sessionId: body.sessionId, a: body.a, b: body.b, matchNo }, { mode });
    if (!insight) return Response.json({ error: "Trận này có người chưa có trong CLB." }, { status: 400 });
    return Response.json({ ok: true, insight });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn thử lại sau ít phút nhé.", busy: true }, { status: 503 });
    return jsonError(error);
  }
}

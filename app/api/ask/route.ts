import { AiBusyError, aiEnabled, type ChatTurn } from "@/lib/ai-writer";
import { askClub } from "@/lib/club-ask";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
// Five tries of up to 16 s each (lib/club-ask.ts).
export const maxDuration = 90;

const MAX_TURNS = 10;
const MAX_CHARS = 1000;

// POST /api/ask { turns: [{ role: "user" | "assistant", content }] } — any signed-in member asks about the club; the
// last turn is the question. Only the last few turns are kept, each cut to a sensible length.
export async function POST(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    if (!aiEnabled()) return Response.json({ error: "Hỏi AI chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { turns?: unknown };
    const turns = (Array.isArray(body.turns) ? body.turns : [])
      .filter((turn): turn is ChatTurn => Boolean(turn) && (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string" && turn.content.trim().length > 0)
      .slice(-MAX_TURNS)
      .map((turn) => ({ role: turn.role, content: turn.content.trim().slice(0, turn.role === "user" ? MAX_CHARS : MAX_CHARS * 3) }));
    while (turns.length && turns[0].role !== "user") turns.shift();
    if (!turns.length || turns[turns.length - 1].role !== "user") return Response.json({ error: "Bạn chưa nhập câu hỏi." }, { status: 400 });
    const { text } = await askClub(admin, profile.full_name || "Thành viên", turns);
    return Response.json({ ok: true, answer: text });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn hỏi lại sau ít phút nhé." }, { status: 503 });
    return jsonError(error);
  }
}

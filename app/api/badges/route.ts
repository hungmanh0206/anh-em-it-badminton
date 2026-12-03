import { aiEnabled } from "@/lib/ai-writer";
import { badgeBoard } from "@/lib/badges-server";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/badges[?notes=1] — any signed-in member: every personal badge, who holds it and who is on the way; with
// notes=1 the AI lines are written (or brought up to date) for badges whose holders changed.
export async function GET(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const withNotes = new URL(request.url).searchParams.get("notes") === "1" && aiEnabled();
    return Response.json({ ok: true, ...(await badgeBoard(admin, { withNotes })) });
  } catch (error) {
    return jsonError(error);
  }
}

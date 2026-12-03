import { jsonError, requireUser } from "@/lib/supabase-admin";
import { weekHighlights } from "@/lib/week-highlights";

export const dynamic = "force-dynamic";

// GET /api/week-highlights — any signed-in member: the latest played session's highlights for "Tuần này" on Home.
export async function GET(request: Request) {
  try {
    const { admin } = await requireUser(request);
    return Response.json({ ok: true, week: await weekHighlights(admin) });
  } catch (error) {
    return jsonError(error);
  }
}

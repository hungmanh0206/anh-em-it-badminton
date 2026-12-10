import { drawMemberSlot } from "@/lib/draw-slot-server";
import { ApiError, jsonError, requireUser } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await requireUser(request);
    const body = await request.json().catch(() => null);
    if (typeof body?.sessionId !== "string" || !body.sessionId) {
      throw new ApiError(400, "Thiếu phiên thi đấu để chọn số.");
    }
    const { drawnNumber, level, pool, autoAssigned } = await drawMemberSlot(admin, user.id, profile.level, body.sessionId);
    return Response.json({ drawnNumber, level, pool, autoAssigned });
  } catch (error) {
    return jsonError(error);
  }
}

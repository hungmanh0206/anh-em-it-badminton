import { openSessionDraw } from "@/lib/session-draw-open-server";
import { ApiError, jsonError, requireSessionManager } from "@/lib/supabase-admin";

type Body = {
  sessionId?: string;
};

// «Xác nhận điểm danh & mở chọn số»: the checks and the change live in lib/session-draw-open-server.ts (the Zalo bot
// uses them too).
export async function POST(request: Request) {
  try {
    const { admin } = await requireSessionManager(request);
    const body = await request.json().catch(() => ({})) as Body;
    if (!body.sessionId) throw new ApiError(400, "Thiếu phiên điểm danh.");
    const status = await openSessionDraw(admin, body.sessionId);
    return Response.json({ ok: true, status });
  } catch (error) {
    return jsonError(error);
  }
}

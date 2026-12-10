import { after } from "next/server";
import { openSessionDraw } from "@/lib/session-draw-open-server";
import { announceDrawOpened } from "@/lib/zalo-announce";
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
    const { status, opened } = await openSessionDraw(admin, body.sessionId);
    const sessionId = body.sessionId;
    if (opened) after(() => announceDrawOpened(admin, sessionId).catch((error) => console.error("Zalo: draw announcement failed", error)));
    return Response.json({ ok: true, status });
  } catch (error) {
    return jsonError(error);
  }
}

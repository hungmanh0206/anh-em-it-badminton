import { after } from "next/server";
import { createSessionSchedule } from "@/lib/session-schedule-server";
import { announceSchedule } from "@/lib/zalo-announce";
import { jsonError, requireSessionManager } from "@/lib/supabase-admin";

type Body = {
  sessionId?: string;
  status?: "scheduled";
};

// «Tạo lịch thi đấu»: the checks and the change live in lib/session-schedule-server.ts (the Zalo bot uses them too).
export async function POST(request: Request) {
  try {
    const { admin } = await requireSessionManager(request);
    const body = await request.json() as Body;
    if (!body.sessionId || body.status !== "scheduled") return Response.json({ error: "Trạng thái phiên không hợp lệ." }, { status: 400 });
    const sessionId = body.sessionId;
    if (await createSessionSchedule(admin, sessionId)) after(() => announceSchedule(admin, sessionId).catch((error) => console.error("Zalo: schedule announcement failed", error)));
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

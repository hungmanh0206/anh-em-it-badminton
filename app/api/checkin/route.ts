import { after } from "next/server";
import { saveCheckin } from "@/lib/checkin-server";
import { announceCheckinComplete } from "@/lib/zalo-announce";
import { ApiError, jsonError, requireUser } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await requireUser(request);
    const body = await request.json().catch(() => null);
    if (typeof body?.attending !== "boolean") throw new ApiError(400, "Thiếu lựa chọn điểm danh.");
    const { mayCompleteCheckin, ...result } = await saveCheckin(admin, user.id, profile.level, { attending: body.attending, sessionId: body.sessionId });
    if (mayCompleteCheckin) after(() => announceCheckinComplete(admin, result.sessionId).catch((error) => console.error("Zalo: check-in announcement failed", error)));
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}

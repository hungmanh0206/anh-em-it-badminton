import { saveCheckin } from "@/lib/checkin-server";
import { ApiError, jsonError, requireUser } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await requireUser(request);
    const body = await request.json().catch(() => null);
    if (typeof body?.attending !== "boolean") throw new ApiError(400, "Thiếu lựa chọn điểm danh.");
    return Response.json(await saveCheckin(admin, user.id, profile.level, { attending: body.attending, sessionId: body.sessionId }));
  } catch (error) {
    return jsonError(error);
  }
}

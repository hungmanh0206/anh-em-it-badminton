import { closeMonth, isMonthKey } from "@/lib/month-close-server";
import { ELO_LEVEL_ONE_SIZE } from "@/lib/elo/constants";
import { jsonError, requireAdmin } from "@/lib/supabase-admin";
import { after } from "next/server";
import { announceMonthClosed } from "@/lib/zalo-announce";

type Body = {
  month?: string;
};

// «Chốt BXH»: the checks and the changes live in lib/month-close-server.ts (the Zalo bot uses them too).
export async function POST(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const body = await request.json() as Body;
    if (!isMonthKey(body.month)) return Response.json({ error: "Tháng cần chốt không hợp lệ." }, { status: 400 });
    const result = await closeMonth(admin, body.month);
    if (result.alreadyClosed) return Response.json({ ok: true, alreadyClosed: true, nextMonth: result.nextMonth });
    after(() => announceMonthClosed(admin, result.month).catch((error) => console.error("Zalo: month announcement failed", error)));
    after(result.recap);
    return Response.json({ ok: true, month: result.month, nextMonth: result.nextMonth, promotedCount: ELO_LEVEL_ONE_SIZE, memberCount: result.memberCount });
  } catch (error) {
    return jsonError(error);
  }
}

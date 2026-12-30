import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { loadSessionChanges } from "@/lib/session-changes-server";
import { dailyReminder } from "@/lib/zalo-announce";

export const dynamic = "force-dynamic";

// GET /api/zalo/reminder — Vercel Cron, every morning at about 9:00 VN (vercel.json), with
// `Authorization: Bearer <CRON_SECRET>`: the bot reminds the club's Zalo group of what the session is waiting for
// (lib/zalo-announce.ts dailyReminder).
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const admin = createSupabaseAdmin();
    await loadSessionChanges(admin);
    return Response.json({ ok: true, posted: await dailyReminder(admin) });
  } catch (error) {
    console.error("Zalo reminder failed", error);
    return Response.json({ error: "Zalo reminder failed" }, { status: 500 });
  }
}

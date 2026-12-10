import { ApiError, jsonError, requireAdmin } from "@/lib/supabase-admin";
import { zaloApi, zaloWebhookSecret, zaloWebhookUrl } from "@/lib/zalo";

export async function POST(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const hostname = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const secret = zaloWebhookSecret();
    if (process.env.VERCEL_ENV !== "production" || !hostname || !secret || !process.env.ZALO_BOT_TOKEN) {
      throw new ApiError(503, "Cần cấu hình bot trên Vercel Production trước khi kích hoạt.");
    }

    const { error } = await admin.from("zalo_member_links").select("member_id", { head: true }).limit(1);
    if (error) throw new ApiError(503, "Cần chạy migration 022_zalo_attendance.sql trên Supabase trước.");

    if (!/^[A-Za-z0-9_-]{8,256}$/.test(secret)) {
      throw new ApiError(503, "ZALO_WEBHOOK_SECRET cần dài 8–256 ký tự, chỉ gồm chữ cái A–Z, a–z, chữ số, dấu gạch dưới hoặc gạch ngang.");
    }
    await zaloApi("getMe", {});
    const result = await zaloApi("setWebhook", {
      url: zaloWebhookUrl()!,
      secret_token: secret,
    });
    const verification = result?.verification ?? await zaloApi("testWebhook", {});
    if (verification?.ok !== true) {
      const outcome = verification?.outcome;
      const detail = typeof outcome === "string" && /^webhook\.[a-z0-9.]{1,45}$/.test(outcome) ? ` (${outcome})` : "";
      throw new ApiError(502, `Zalo đã lưu webhook nhưng chưa xác minh được kết nối${detail}.`);
    }
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

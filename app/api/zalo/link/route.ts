import { ApiError, jsonError, requireUser } from "@/lib/supabase-admin";
import { hashZaloCode, zaloApi, zaloWebhookUrl } from "@/lib/zalo";

// GET /api/zalo/link — the signed-in member's Zalo status (linked or not); an admin also gets whether the club bot's
// webhook points at this app. Nothing about the Zalo account itself is returned.
export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await requireUser(request);
    const { data, error } = await admin.from("zalo_member_links").select("member_id").eq("member_id", user.id).maybeSingle();
    if (error) throw error;
    let bot: { configured: boolean; active: boolean } | undefined;
    if (profile.role === "admin") {
      const configured = Boolean(process.env.ZALO_BOT_TOKEN && process.env.ZALO_WEBHOOK_SECRET);
      let active = false;
      if (configured) {
        const info = await zaloApi("getWebhookInfo", {}).catch(() => null) as { url?: string } | null;
        active = Boolean(info?.url && info.url === zaloWebhookUrl());
      }
      bot = { configured, active };
    }
    return Response.json({ ok: true, linked: Boolean(data), ...(bot ? { bot } : {}) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user } = await requireUser(request);
    const body = await request.json().catch(() => null);
    if (body?.unlink === true) {
      const { error } = await admin.from("zalo_member_links").delete().eq("member_id", user.id);
      if (error) throw error;
      return Response.json({ ok: true });
    }
    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!/^[0-9A-F]{12}$/.test(code)) throw new ApiError(400, "Mã liên kết gồm 12 ký tự.");
    const { data, error } = await admin.rpc("redeem_zalo_link", { p_code_hash: hashZaloCode(code), p_member_id: user.id });
    if (error?.code === "23505") throw new ApiError(409, "Hồ sơ này đã liên kết với Zalo. Hủy liên kết trước khi đổi tài khoản.");
    if (error) throw error;
    if (!data) throw new ApiError(400, "Mã đã hết hạn, đã dùng hoặc tài khoản Zalo đã liên kết.");
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

import { ApiError, jsonError, requireAdmin } from "@/lib/supabase-admin";

// GET /api/zalo/unanswered — the latest questions the Zalo bot could not answer or was told it got wrong (admins only),
// so its understanding can be improved. Nothing about who asked is stored. DELETE { id } removes one, {} clears all.
export async function GET(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const { data, error } = await admin.from("zalo_unanswered").select("id, question, reason, answer, created_at")
      .order("created_at", { ascending: false }).limit(30);
    // Before migration 025 the table does not exist yet: an empty list, not an error.
    if (error) return Response.json({ ok: true, items: [], ready: false });
    return Response.json({ ok: true, items: data ?? [], ready: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as { id?: unknown };
    if (body.id !== undefined && !(typeof body.id === "number" && Number.isInteger(body.id))) throw new ApiError(400, "Mục không hợp lệ.");
    const query = admin.from("zalo_unanswered").delete();
    const { error } = await (typeof body.id === "number" ? query.eq("id", body.id) : query.gt("id", 0));
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

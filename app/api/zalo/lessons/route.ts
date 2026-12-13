import { ApiError, jsonError, requireAdmin } from "@/lib/supabase-admin";
import { addLesson } from "@/lib/zalo-lessons";

// The Zalo bot's lessons (lib/zalo-lessons.ts), admins only.
//   GET                    the lessons, waiting ones first; ready: false before migration 027
//   POST   { lesson }      the admin teaches one (approved at once)
//   PATCH  { id }          approves a waiting lesson
//   DELETE { id }          removes one
const idOf = (body: { id?: unknown }) => {
  if (typeof body.id !== "number" || !Number.isInteger(body.id) || body.id < 1) throw new ApiError(400, "Bài học không hợp lệ.");
  return body.id;
};

export async function GET(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const { data, error } = await admin.from("zalo_lessons").select("id, lesson, source, author, context, approved, created_at")
      .order("approved", { ascending: true }).order("created_at", { ascending: false }).limit(100);
    if (error) return Response.json({ ok: true, items: [], ready: false });
    return Response.json({ ok: true, items: data ?? [], ready: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, profile } = await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as { lesson?: unknown };
    if (typeof body.lesson !== "string" || body.lesson.trim().length < 3) throw new ApiError(400, "Bài học cần ít nhất 3 ký tự.");
    if (body.lesson.length > 300) throw new ApiError(400, "Bài học tối đa 300 ký tự.");
    const status = await addLesson(admin, { text: body.lesson, source: "taught", approved: true, author: profile.full_name });
    if (status === "not_ready") throw new ApiError(400, "Cần chạy migration 027 trong Supabase trước.");
    return Response.json({ ok: true, status });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const id = idOf(await request.json().catch(() => ({})));
    const { error } = await admin.from("zalo_lessons").update({ approved: true }).eq("id", id);
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { admin } = await requireAdmin(request);
    const id = idOf(await request.json().catch(() => ({})));
    const { error } = await admin.from("zalo_lessons").delete().eq("id", id);
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

import { after } from "next/server";
import { AiBusyError, aiEnabled } from "@/lib/ai-writer";
import { dismissRaceNote, ensureRaceNote, monthRace, storedRaceNote } from "@/lib/month-race-server";
import { jsonError, requireUser } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/month-race { force? } — any signed-in member. The current month's title race: each member's chance to be
// champion (worked out at once) and the stored AI comment. Without `force` the comment is brought up to date after
// the reply (everyone sees it through realtime); with `force` (the button) it is rewritten now and returned.
export async function POST(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { force?: unknown };
    const race = await monthRace(admin);
    if (!race) return Response.json({ ok: true, race: null });
    if (body.force === true) {
      if (!aiEnabled()) return Response.json({ error: "Bình luận chưa được bật (thiếu AI key trên server)." }, { status: 503 });
      const note = await ensureRaceNote(admin, race, { force: true });
      if (!note?.content) return Response.json({ error: "Chưa bình luận được, hoặc bảng bình luận chưa được tạo (migration 021)." }, { status: 400 });
      return Response.json({ ok: true, race, content: note.content });
    }
    const content = await storedRaceNote(admin, race.month);
    if (aiEnabled()) after(() => ensureRaceNote(admin, race).catch((error) => console.error("race note failed", error)));
    return Response.json({ ok: true, race, content });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn thử lại sau ít phút nhé." }, { status: 503 });
    return jsonError(error);
  }
}

// DELETE /api/month-race — any signed-in member: remove the comment; it comes back only when the race really moves.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireUser(request);
    const race = await monthRace(admin);
    if (race) await dismissRaceNote(admin, race);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

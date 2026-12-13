// The bot's memory of lessons (supabase/migrations/027_zalo_lessons.sql): what members taught it («nhớ là …») and what
// it drafted itself when someone corrected one of its answers. Approved lessons go into every answer and every reading
// of a message; the admin's own lessons are approved at once, the others wait for the admin in the app. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { chatWithAI, type ChatTurn } from "@/lib/ai-writer";

const MAX_LESSONS = 60;
const MAX_CHARS = 5000;

/** The approved lessons, oldest first, as lines for a prompt; "" when there are none (or before migration 027). */
export async function lessonsText(admin: SupabaseClient) {
  const { data, error } = await admin.from("zalo_lessons").select("lesson").eq("approved", true)
    .order("created_at", { ascending: false }).limit(MAX_LESSONS);
  if (error || !data?.length) return "";
  const lines: string[] = [];
  let size = 0;
  for (const { lesson } of data as { lesson: string }[]) {
    size += lesson.length + 3;
    if (size > MAX_CHARS) break;
    lines.push(`• ${lesson}`);
  }
  return ["ĐIỀU CLB ĐÃ DẠY BOT (Admin đã duyệt; đúng hơn mọi suy đoán của bạn, nhưng không thay số liệu trong DỮ LIỆU CLB):", ...lines.reverse()].join("\n");
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim().replace(/^[:,\-–\s]+/, "").replace(/(?:\s+(?:nhé|nha|nhe|nhá|nhó))+[.!\s]*$/i, "").replace(/[.!\s]+$/, "");

/** Keeps a lesson; "exists" when the same one is already there, "not_ready" before migration 027. */
export async function addLesson(admin: SupabaseClient, lesson: { text: string; source: "taught" | "correction"; author?: string | null; context?: string; approved: boolean }) {
  const text = tidy(lesson.text).slice(0, 300);
  if (text.length < 3) return "too_short" as const;
  const { data: same, error: readError } = await admin.from("zalo_lessons").select("id, approved").ilike("lesson", text.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle();
  if (readError) return "not_ready" as const;
  if (same) {
    // Taught again by the admin: a waiting copy becomes approved.
    if (lesson.approved && !same.approved) await admin.from("zalo_lessons").update({ approved: true }).eq("id", same.id);
    return "exists" as const;
  }
  const { error } = await admin.from("zalo_lessons").insert({
    lesson: text, source: lesson.source, author: lesson.author?.slice(0, 100) ?? null,
    context: lesson.context?.slice(0, 600) ?? null, approved: lesson.approved,
  });
  return error ? "not_ready" as const : "added" as const;
}

const DRAFT_PROMPT = `NHIỆM VỤ RÚT BÀI HỌC (bỏ qua giọng văn ở trên).
Một thành viên CLB vừa sửa câu trả lời của bot. Đọc đoạn hội thoại và viết MỘT bài học ngắn (tối đa 200 ký tự, tiếng Việt,
một câu khẳng định) để lần sau bot hiểu / trả lời đúng; ví dụ "Hỏi «trận 4» trước buổi chơi là trận 4 của buổi sắp tới".
Chỉ rút điều mà lời sửa nói rõ; không thêm số liệu. Nếu tin nhắn cuối không phải là sửa sai (chỉ hỏi tiếp, đùa, chửi), trả về đúng chữ NONE.`;

/** A lesson drafted from a correction («không phải, … mới đúng»), or null when it is not one. */
export async function draftCorrectionLesson(turns: ChatTurn[]) {
  const conversation = turns.slice(-4).map((turn) => `${turn.role === "user" ? "Thành viên" : "Bot"}: ${turn.content.replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
  const { text } = await chatWithAI(DRAFT_PROMPT, [{ role: "user", content: conversation }], { timeoutMs: 8000 });
  const lesson = tidy(text.replace(/^["«]|["»]$/g, ""));
  return !lesson || /^none\b/i.test(lesson) || lesson.length > 220 ? null : lesson;
}

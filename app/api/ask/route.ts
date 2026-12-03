import { AiBusyError, aiEnabled, type ChatTurn } from "@/lib/ai-writer";
import { askClub } from "@/lib/club-ask";
import { ApiError, jsonError, requireUser } from "@/lib/supabase-admin";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
// Five tries of up to 16 s each (lib/club-ask.ts).
export const maxDuration = 90;

// The AI sees the last few turns; a conversation keeps up to MAX_STORED.
const CONTEXT_TURNS = 10;
const MAX_STORED = 200;
const MAX_QUESTION = 1000;
const MAX_TITLE = 80;

type Conversation = { id: string; title: string; turns: ChatTurn[] };

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
// Missing until migration 020 is run: questions are still answered, just not kept.
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("ask_conversations"));
const titleFrom = (question: string) => (question.length > 60 ? `${question.slice(0, 57).trimEnd()}…` : question);

async function ownConversation(admin: SupabaseClient, memberId: string, id: string) {
  const { data, error } = await admin.from("ask_conversations").select("id, title, turns").eq("id", id).eq("member_id", memberId).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError(404, "Không tìm thấy cuộc trò chuyện này.");
  return data as Conversation;
}

// POST /api/ask { conversationId?, question } — any signed-in member asks about the club. Without a conversation id a
// new conversation starts, titled after the question. Answers { conversationId, title, answer, saved }.
export async function POST(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    if (!aiEnabled()) return Response.json({ error: "Hỏi AI chưa được bật (thiếu AI key trên server)." }, { status: 503 });
    const body = await request.json().catch(() => ({})) as { conversationId?: unknown; question?: unknown };
    const question = typeof body.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";
    if (!question) return Response.json({ error: "Bạn chưa nhập câu hỏi." }, { status: 400 });

    let conversation: Conversation | null = null;
    let storable = true;
    if (isId(body.conversationId)) {
      try {
        conversation = await ownConversation(admin, profile.id, body.conversationId);
      } catch (error) {
        if (!isMissingTable(error as { code?: string })) throw error;
        storable = false;
      }
    }
    const history = (conversation?.turns ?? []).slice(-CONTEXT_TURNS);
    const { text: answer } = await askClub(admin, profile.full_name || "Thành viên", [...history, { role: "user", content: question }]);
    // The asker pressed stop (or left): nothing is kept, so the conversation shows what they saw.
    if (request.signal.aborted) return new Response(null, { status: 499 });
    const turns = [...(conversation?.turns ?? []), { role: "user" as const, content: question }, { role: "assistant" as const, content: answer }].slice(-MAX_STORED);

    if (storable) {
      const now = new Date().toISOString();
      const result = conversation
        ? await admin.from("ask_conversations").update({ turns, updated_at: now }).eq("id", conversation.id).eq("member_id", profile.id).select("id, title").single()
        : await admin.from("ask_conversations").insert({ member_id: profile.id, title: titleFrom(question), turns, updated_at: now }).select("id, title").single();
      if (result.error) {
        if (!isMissingTable(result.error)) throw result.error;
      } else {
        return Response.json({ ok: true, conversationId: result.data.id, title: result.data.title, answer, saved: true });
      }
    }
    return Response.json({ ok: true, conversationId: null, title: titleFrom(question), answer, saved: false });
  } catch (error) {
    if (error instanceof AiBusyError) return Response.json({ error: "AI đang quá tải, bạn hỏi lại sau ít phút nhé." }, { status: 503 });
    return jsonError(error);
  }
}

// PATCH /api/ask { conversationId, title } — rename one of your conversations.
export async function PATCH(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { conversationId?: unknown; title?: unknown };
    const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ").slice(0, MAX_TITLE) : "";
    if (!isId(body.conversationId) || !title) return Response.json({ error: "Tên cuộc trò chuyện không được để trống." }, { status: 400 });
    const { data, error } = await admin.from("ask_conversations").update({ title }).eq("id", body.conversationId).eq("member_id", profile.id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Không tìm thấy cuộc trò chuyện này." }, { status: 404 });
    return Response.json({ ok: true, title });
  } catch (error) {
    return jsonError(error);
  }
}

// DELETE /api/ask { conversationId } — delete one of your conversations.
export async function DELETE(request: Request) {
  try {
    const { admin, profile } = await requireUser(request);
    const body = await request.json().catch(() => ({})) as { conversationId?: unknown };
    if (!isId(body.conversationId)) return Response.json({ error: "Thiếu cuộc trò chuyện." }, { status: 400 });
    const { error } = await admin.from("ask_conversations").delete().eq("id", body.conversationId).eq("member_id", profile.id);
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

// AI recap of a played session: a few lines of Vietnamese commentary written by an AI model from facts the code works
// out (lib/session-recap-facts.js). Stored in public.session_recaps (migration 017), rewritten only when the results change.
// Server only: the API key never reaches the browser.
//
// The AI call itself, and which models are tried, live in lib/ai-writer.ts.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiEnabled, AiBusyError, writeWithAI } from "@/lib/ai-writer";
import { sessionContext } from "@/lib/month-context";
import { buildSessionRecapFacts, sessionRecapSource } from "@/lib/session-recap-facts";

/** Kept for the routes: every model was busy. */
export { AiBusyError as RecapBusyError };

type StoredMatch = { id: string; match_no: number; team_a: string[]; team_b: string[]; score_a: number | null; score_b: number | null };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em chơi đánh đôi mỗi thứ Bảy.
Bạn viết đoạn đánh giá ngắn cho một buổi thi đấu, để cả CLB đọc trong app và gửi vào nhóm chat.

Cách viết:
- Tiếng Việt tự nhiên, theo giọng văn của CLB ở trên.
- 4 đến 6 câu, khoảng 80–130 chữ, một đoạn văn liền. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 2 emoji.
- Nhắc đến: người hoặc cặp nổi bật nhất, trận sát nút nhất hoặc thắng đậm nhất, ai lên hoặc xuống ELO nhiều nhất nếu có, và một câu kết hẹn buổi sau.
- Chỉ dùng tên, tỉ số và con số có trong dữ liệu. Không bịa thêm tình tiết (cú đánh, chấn thương, cảm xúc) không có trong dữ liệu.
- Gọi người chơi bằng tên như trong dữ liệu. Tỉ số viết dạng 21-19.
- Ngày và tháng lấy đúng từ calendar: calendar.day là thứ và ngày thật của buổi (buổi dời thì có movedFrom); calendarNote cho biết đây là buổi đầu tháng, buổi cuối tháng hay buổi giữa tháng. Buổi đầu tháng thì đừng nói như đang giữa cuộc đua; buổi cuối tháng thì câu kết hướng tới tháng sau.

Chỉ trả về đoạn đánh giá, không thêm lời dẫn.`;

/** True when this deployment can write recaps (the key is set in the server environment). */
export const recapEnabled = aiEnabled;

/** Missing table (migration 017 not run yet): recaps quietly switch off instead of failing score saves. */
export const isMissingRecapTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("session_recaps"));

async function loadSession(admin: SupabaseClient, sessionId: string) {
  const [{ data: session, error: sessionError }, { data: matches, error: matchError }, { data: profiles, error: profileError }] = await Promise.all([
    admin.from("play_sessions").select("id, session_date, status").eq("id", sessionId).single(),
    admin.from("matches").select("id, match_no, team_a, team_b, score_a, score_b").eq("session_id", sessionId).order("match_no"),
    admin.from("profiles").select("id, full_name"),
  ]);
  if (sessionError) throw sessionError;
  if (matchError) throw matchError;
  if (profileError) throw profileError;
  const matchRows = (matches || []) as StoredMatch[];
  const { data: eloChanges, error: eloError } = matchRows.length
    ? await admin.from("elo_history").select("member_id, match_id, elo_change, elo_after").in("match_id", matchRows.map((match) => match.id))
    : { data: [], error: null };
  // ELO is a bonus for the recap: without its tables the recap is written from the scores alone.
  if (eloError) console.error("session recap: ELO history unavailable", eloError);
  const names = Object.fromEntries(((profiles || []) as { id: string; full_name: string }[]).map((profile) => [profile.id, profile.full_name]));
  return { session: session as { id: string; session_date: string; status: string }, matches: matchRows, names, eloChanges: eloError ? [] : eloChanges || [] };
}

/**
 * Makes sure a completed session has an up-to-date recap. Returns the stored recap, or null when there is none to
 * write (session not completed, no API key, migration not run). `force` rewrites it even if the results are unchanged.
 */
export async function ensureSessionRecap(admin: SupabaseClient, sessionId: string, { force = false } = {}) {
  if (!recapEnabled()) return null;
  const { session, matches, names, eloChanges } = await loadSession(admin, sessionId);
  if (session.status !== "completed") return null;

  const sourceHash = createHash("sha256").update(sessionRecapSource(matches)).digest("hex");
  const { data: existing, error: readError } = await admin.from("session_recaps").select("content, source_hash, generated_at").eq("session_id", sessionId).maybeSingle();
  if (readError) {
    if (isMissingRecapTable(readError)) return null;
    throw readError;
  }
  if (existing && existing.source_hash === sourceHash && !force) return existing;

  const recapFacts = buildSessionRecapFacts({ sessionDate: session.session_date, matches, names, eloChanges });
  if (!recapFacts.matchCount) return null;
  const facts = { ...recapFacts, calendar: await sessionContext(admin, session.session_date, (id) => names[id] ?? "?") };
  const { text, model } = await writeWithAI(SYSTEM_PROMPT, `Dữ liệu buổi thi đấu (JSON):\n${JSON.stringify(facts)}\n\nViết đoạn đánh giá buổi này.`);
  const row = { session_id: sessionId, content: text, source_hash: sourceHash, model, generated_at: new Date().toISOString() };
  const { error: writeError } = await admin.from("session_recaps").upsert(row, { onConflict: "session_id" });
  if (writeError) throw writeError;
  return row;
}

/**
 * An Admin removed the review. It stays removed: an empty row for the current results keeps the cron and score saves
 * from writing it again, until a score changes or someone asks for a review.
 */
export async function dismissSessionRecap(admin: SupabaseClient, sessionId: string) {
  const { matches } = await loadSession(admin, sessionId);
  const sourceHash = createHash("sha256").update(sessionRecapSource(matches)).digest("hex");
  const { error } = await admin.from("session_recaps").upsert({ session_id: sessionId, content: "", source_hash: sourceHash, model: null, generated_at: new Date().toISOString() }, { onConflict: "session_id" });
  if (error) throw error;
}

/** A session that is no longer complete (a result taken back out) loses its recap until it is complete again. */
export async function clearSessionRecap(admin: SupabaseClient, sessionId: string) {
  const { error } = await admin.from("session_recaps").delete().eq("session_id", sessionId);
  if (error && !isMissingRecapTable(error)) throw error;
}

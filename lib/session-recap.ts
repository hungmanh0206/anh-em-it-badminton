// AI recap of a played session: a few lines of Vietnamese commentary written by an AI model from facts the code works
// out (lib/session-recap-facts.js). Stored in public.session_recaps (migration 017), rewritten only when the results change.
// Server only: the API key never reaches the browser.
//
// Any OpenAI-compatible chat completions API works. Two providers, set on the server (Vercel env):
//   Main (Google Gemini by default):
//     AI_API_KEY           the key (GEMINI_API_KEY is accepted too)
//     AI_BASE_URL          default https://generativelanguage.googleapis.com/v1beta/openai
//                          (LM Studio: http://<host>:1234/v1, OpenRouter: https://openrouter.ai/api/v1, ...)
//     AI_MODEL             default gemini-3.8-flash
//     AI_FALLBACK_MODELS   comma-separated, tried in turn when the main model fails
//                          (default on Gemini: gemini-3.6-flash,gemini-3.5-flash-lite)
//     AI_REASONING_EFFORT  default "low" on Gemini, not sent elsewhere unless set
//   Backup, used when every main model fails (Groq by default):
//     AI_BACKUP_API_KEY    the key (GROQ_API_KEY is accepted too); without it there is no backup
//     AI_BACKUP_BASE_URL   default https://api.groq.com/openai/v1
//     AI_BACKUP_MODEL      default openai/gpt-oss-120b
//     AI_BACKUP_REASONING_EFFORT  default "low" on Groq
// When every model fails for being busy, the daily cron (app/api/session-recap/cron) tries again.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSessionRecapFacts, sessionRecapSource } from "@/lib/session-recap-facts";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
type Provider = { baseUrl: string; apiKey: string; reasoningEffort: string; model: string };
const list = (value: string) => value.split(",").map((name) => name.trim()).filter(Boolean);
const trimUrl = (url: string) => url.replace(/\/+$/, "");

// Every model to try, in order: the main model, once more after a pause, the main provider's fallbacks, then the backup.
const recapAttempts = (): Provider[] => {
  const env = process.env;
  const mainUrl = trimUrl(env.AI_BASE_URL || GEMINI_BASE_URL);
  const mainKey = env.AI_API_KEY || env.GEMINI_API_KEY || "";
  const mainEffort = env.AI_REASONING_EFFORT || (mainUrl === GEMINI_BASE_URL ? "low" : "");
  const mainModel = env.AI_MODEL || "gemini-3.8-flash";
  const fallbacks = list(env.AI_FALLBACK_MODELS ?? (mainUrl === GEMINI_BASE_URL ? "gemini-3.6-flash,gemini-3.5-flash-lite" : ""));
  const backupUrl = trimUrl(env.AI_BACKUP_BASE_URL || GROQ_BASE_URL);
  const backupKey = env.AI_BACKUP_API_KEY || env.GROQ_API_KEY || "";
  const backupEffort = env.AI_BACKUP_REASONING_EFFORT || (backupUrl === GROQ_BASE_URL ? "low" : "");
  return [
    ...(mainKey ? [mainModel, mainModel, ...fallbacks].map((model) => ({ baseUrl: mainUrl, apiKey: mainKey, reasoningEffort: mainEffort, model })) : []),
    ...(backupKey ? [{ baseUrl: backupUrl, apiKey: backupKey, reasoningEffort: backupEffort, model: env.AI_BACKUP_MODEL || "openai/gpt-oss-120b" }] : []),
  ];
};

type StoredMatch = { id: string; match_no: number; team_a: string[]; team_b: string[]; score_a: number | null; score_b: number | null };

const SYSTEM_PROMPT = `Bạn là bình luận viên vui tính của CLB cầu lông "Anh Em IT", một nhóm anh em dân IT chơi đánh đôi mỗi thứ Bảy.
Bạn viết đoạn đánh giá ngắn cho một buổi thi đấu, để cả CLB đọc trong app và gửi vào nhóm chat.

Cách viết:
- Tiếng Việt tự nhiên, giọng thân mật kiểu anh em, hài hước nhẹ nhàng; trêu vui được nhưng không chê bai hay làm ai mất mặt.
- 4 đến 6 câu, khoảng 80–130 chữ, một đoạn văn liền. Không tiêu đề, không gạch đầu dòng, không markdown; tối đa 2 emoji.
- Nhắc đến: người hoặc cặp nổi bật nhất, trận sát nút nhất hoặc thắng đậm nhất, ai lên hoặc xuống ELO nhiều nhất nếu có, và một câu kết hẹn buổi sau.
- Chỉ dùng tên, tỉ số và con số có trong dữ liệu. Không bịa thêm tình tiết (cú đánh, chấn thương, cảm xúc) không có trong dữ liệu.
- Gọi người chơi bằng tên như trong dữ liệu. Tỉ số viết dạng 21-19.

Chỉ trả về đoạn đánh giá, không thêm lời dẫn.`;

/** True when this deployment can write recaps (the key is set in the server environment). */
export const recapEnabled = () => recapAttempts().length > 0;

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

/** Every model tried was overloaded or rate-limited: worth trying again in a few minutes. */
export class RecapBusyError extends Error {}

// Overloaded, rate-limited or briefly down: the next model (or a later try) may well work.
const BUSY_STATUSES = new Set([429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function askModel({ baseUrl, apiKey, reasoningEffort, model }: Provider, facts: ReturnType<typeof buildSessionRecapFacts>) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Dữ liệu buổi thi đấu (JSON):\n${JSON.stringify(facts)}\n\nViết đoạn đánh giá buổi này.` },
      ],
      // A short write-up from given facts needs little reasoning.
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    }),
    // Five tries must fit in the route's 60 s.
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return { busy: BUSY_STATUSES.has(response.status), error: `${model}: ${response.status} ${(await response.text()).slice(0, 300)}` };
  const payload = await response.json() as { model?: string; choices?: { message?: { content?: string | null } }[] };
  // Local reasoning models (Qwen3 in LM Studio, ...) can put their reasoning in <think> tags inside the reply.
  const text = String(payload.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!text) return { busy: true, error: `${model}: empty reply` };
  return { text, model: payload.model || model };
}

// Tries each model in turn (recapAttempts). Any failure moves on to the next one: a busy main model, but also a
// renamed one or a bad key, which the backup can still cover.
async function writeRecap(facts: ReturnType<typeof buildSessionRecapFacts>) {
  const errors: { busy: boolean; error: string }[] = [];
  for (const [index, attempt] of recapAttempts().entries()) {
    if (index === 1) await wait(1500);
    let result;
    try {
      result = await askModel(attempt, facts);
    } catch (error) {
      // Timed out or the connection dropped: treat like a busy model.
      result = { busy: true, error: `${attempt.model}: ${error instanceof Error ? error.message : String(error)}` };
    }
    if ("text" in result && result.text) return { text: result.text, model: result.model };
    errors.push({ busy: Boolean(result.busy), error: result.error ?? `${attempt.model}: no reply` });
  }
  const summary = errors.map((item) => item.error).join(" | ");
  if (errors.length && errors.every((item) => item.busy)) {
    console.error("session recap: every model busy", summary);
    throw new RecapBusyError("All recap models are busy.");
  }
  throw new Error(`Recap request failed: ${summary}`);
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

  const facts = buildSessionRecapFacts({ sessionDate: session.session_date, matches, names, eloChanges });
  if (!facts.matchCount) return null;
  const { text, model } = await writeRecap(facts);
  const row = { session_id: sessionId, content: text, source_hash: sourceHash, model, generated_at: new Date().toISOString() };
  const { error: writeError } = await admin.from("session_recaps").upsert(row, { onConflict: "session_id" });
  if (writeError) throw writeError;
  return row;
}

/** A session that is no longer complete (a result taken back out) loses its recap until it is complete again. */
export async function clearSessionRecap(admin: SupabaseClient, sessionId: string) {
  const { error } = await admin.from("session_recaps").delete().eq("session_id", sessionId);
  if (error && !isMissingRecapTable(error)) throw error;
}

import { hasJargon } from "@/lib/ai-jargon";
import { CLUB_VOICE } from "@/lib/ai-voice";

// Writes a short Vietnamese text with an AI model, trying one model after another until one answers. Used by the
// session review (lib/session-recap.ts) and the month summary (lib/month-recap.ts). Server only.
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

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
type Provider = { baseUrl: string; apiKey: string; reasoningEffort: string; model: string };
const list = (value: string) => value.split(",").map((name) => name.trim()).filter(Boolean);
const trimUrl = (url: string) => url.replace(/\/+$/, "");

// Every model to try, in order: the main model, once more after a pause, the main provider's fallbacks, then the backup.
const aiAttempts = (): Provider[] => {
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

/** Every model tried was overloaded or rate-limited: worth trying again in a few minutes. */
export class AiBusyError extends Error {}

/** True when this deployment has an AI key (the main or the backup provider). */
export const aiEnabled = () => aiAttempts().length > 0;

// Overloaded, rate-limited or briefly down: the next model (or a later try) may well work.
const BUSY_STATUSES = new Set([429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type ChatTurn = { role: "user" | "assistant"; content: string };

async function askModel({ baseUrl, apiKey, reasoningEffort, model }: Provider, system: string, turns: ChatTurn[], timeoutMs: number) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        // The club's voice first, then the feature's own instructions.
        { role: "system", content: `${CLUB_VOICE}\n\n${system}` },
        ...turns,
      ],
      // A short write-up from given facts needs little reasoning.
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    }),
    // Every try must fit in the calling route's maxDuration (five tries of 10 s within 60 s by default).
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) return { busy: BUSY_STATUSES.has(response.status), error: `${model}: ${response.status} ${(await response.text()).slice(0, 300)}` };
  const payload = await response.json() as { model?: string; choices?: { message?: { content?: string | null } }[] };
  // Local reasoning models (Qwen3 in LM Studio, ...) can put their reasoning in <think> tags inside the reply.
  const text = String(payload.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!text) return { busy: true, error: `${model}: empty reply` };
  return { text, model: payload.model || model };
}

// Tries each model in turn (aiAttempts). Any failure moves on to the next one: a busy main model, but also a
// renamed one or a bad key, which the backup can still cover. `turns` is the conversation, ending with the user.
// `deeper`: the first try reasons more ("medium" where the provider takes a reasoning effort), for answers that need
// thinking (questions about the club), with 6 s more for it; the fallbacks stay quick.
export async function chatWithAI(system: string, turns: ChatTurn[], { timeoutMs = 10_000, deeper = false } = {}) {
  const errors: { busy: boolean; error: string }[] = [];
  for (const [index, attempt] of aiAttempts().entries()) {
    if (index === 1) await wait(1500);
    let result;
    try {
      const think = deeper && index === 0 && Boolean(attempt.reasoningEffort);
      result = await askModel(think ? { ...attempt, reasoningEffort: "medium" } : attempt, system, turns, think ? timeoutMs + 6000 : timeoutMs);
    } catch (error) {
      // Timed out or the connection dropped: treat like a busy model.
      result = { busy: true, error: `${attempt.model}: ${error instanceof Error ? error.message : String(error)}` };
    }
    if ("text" in result && result.text) return { text: result.text, model: result.model };
    errors.push({ busy: Boolean(result.busy), error: result.error ?? `${attempt.model}: no reply` });
  }
  const summary = errors.map((item) => item.error).join(" | ");
  if (errors.length && errors.every((item) => item.busy)) {
    console.error("AI writer: every model busy", summary);
    throw new AiBusyError("All AI models are busy.");
  }
  throw new Error(`AI request failed: ${summary}`);
}


/**
 * One question, one answer: the session review, the month summary, the member comment and the notes. A text that
 * still talks shop (code, bug, deploy…, against the club's voice) is asked for once more.
 */
export async function writeWithAI(system: string, user: string) {
  const first = await chatWithAI(system, [{ role: "user", content: user }]);
  if (!hasJargon(first.text)) return first;
  const again = await chatWithAI(`${system}\n\nLƯU Ý: không dùng bất kỳ từ ngữ IT, lập trình, máy tính nào (code, bug, deploy, fix, server, hệ thống…); nói bằng lời đời thường.`, [{ role: "user", content: user }]).catch(() => first);
  return hasJargon(again.text) ? first : again;
}

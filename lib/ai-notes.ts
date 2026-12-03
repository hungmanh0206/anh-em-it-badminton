// Store for short AI texts keyed by name (public.ai_notes, migration 021): the session preview and the title race.
// A note is rewritten only when its source changes (or on request); an empty content means it was removed on purpose.
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeWithAI } from "@/lib/ai-writer";

export const isMissingNotesTable = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (["42P01", "PGRST205"].includes(String(error?.code)) || String(error?.message || "").includes("ai_notes"));

export const fingerprint = (source: string) => createHash("sha256").update(source).digest("hex");

type Note = { content: string; source_hash: string; generated_at: string; model?: string | null };

/**
 * The note under `key`, written (or rewritten) by the AI when there is none, its source changed, or `force`.
 * Returns null when the table is missing (migration 021 not run).
 */
export async function ensureNote(admin: SupabaseClient, key: string, source: string, prompt: { system: string; user: string }, { force = false } = {}): Promise<Note | null> {
  const sourceHash = fingerprint(source);
  const { data: existing, error } = await admin.from("ai_notes").select("content, source_hash, generated_at").eq("key", key).maybeSingle();
  if (error) {
    if (isMissingNotesTable(error)) return null;
    throw error;
  }
  if (existing && existing.source_hash === sourceHash && !force) return existing as Note;
  const { text, model } = await writeWithAI(prompt.system, prompt.user);
  const row = { key, content: text, source_hash: sourceHash, model, generated_at: new Date().toISOString() };
  const { error: writeError } = await admin.from("ai_notes").upsert(row, { onConflict: "key" });
  if (writeError) throw writeError;
  return row;
}

/** Removed on purpose: an empty note for the current source keeps it from being written again on its own. */
export async function dismissNote(admin: SupabaseClient, key: string, source: string) {
  const { error } = await admin.from("ai_notes").upsert({ key, content: "", source_hash: fingerprint(source), model: null, generated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw error;
}

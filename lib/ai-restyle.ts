// Stored AI texts written in the club's old voice (jokes about code, bugs, deploys…) rewritten in plain everyday words,
// keeping every name, number, score and point: reviews, month summaries, member comments and the notes (predictions,
// after-match words, previews, race and badge lines). A rewrite, not a new text, so a prediction still says what was
// expected before its match. Texts someone removed stay removed. Run by the nightly cron until none is left. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasJargon } from "@/lib/ai-jargon";
import { AiBusyError, writeWithAI } from "@/lib/ai-writer";

const RESTYLE_PROMPT = `NHIỆM VỤ: viết lại một đoạn văn CLB đã đăng, theo đúng giọng văn của CLB ở trên.
- Giữ nguyên mọi tên người, con số, tỉ số, ngày tháng và ý chính; giữ độ dài tương đương, giữ emoji nếu có, không thêm thông tin mới.
- Bỏ hết từ ngữ và so sánh về IT, lập trình, máy tính (code, bug, deploy, server, hệ thống…); thay bằng cách nói đời thường, vẫn có chút hài hước.
- Bỏ câu khen chê kỹ thuật (đập, bỏ nhỏ, phòng thủ…) vì dữ liệu chỉ có tỉ số.
Chỉ trả về đoạn đã viết lại, không thêm lời dẫn.`;

const SOURCES = [
  { table: "session_recaps", key: "session_id" },
  { table: "month_recaps", key: "month" },
  { table: "member_recaps", key: "member_id" },
  { table: "ai_notes", key: "key" },
] as const;

type Job = { table: string; key: string; id: string; content: string };

async function findJobs(admin: SupabaseClient) {
  const jobs: Job[] = [];
  for (const { table, key } of SOURCES) {
    const { data, error } = await admin.from(table).select(`${key}, content`).neq("content", "");
    if (error) continue; // a table not made yet
    for (const row of (data || []) as Record<string, string>[]) {
      if (table === "ai_notes" && row.key.startsWith("refresh:")) continue;
      if (hasJargon(row.content)) jobs.push({ table, key, id: row[key], content: row.content });
    }
  }
  return jobs;
}

/** Rewrites old-voice texts until none is left or `budgetMs` runs out; a few AI calls at a time. */
export async function restyleStoredTexts(admin: SupabaseClient, { budgetMs = 150_000, parallel = 3 } = {}) {
  const startedAt = Date.now();
  const jobs = await findJobs(admin);
  let done = 0, failed = 0, busy = false;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      if (busy || Date.now() - startedAt > budgetMs) { jobs.unshift(job); return; }
      try {
        const { text, model } = await writeWithAI(RESTYLE_PROMPT, job.content);
        if (!text.trim()) { failed++; continue; }
        // Only if nobody changed or removed it meanwhile.
        const { error } = await admin.from(job.table).update({ content: text.trim(), model }).eq(job.key, job.id).eq("content", job.content);
        if (error) failed++; else done++;
      } catch (error) {
        if (error instanceof AiBusyError) busy = true;
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  return { done, failed, left: jobs.length };
}

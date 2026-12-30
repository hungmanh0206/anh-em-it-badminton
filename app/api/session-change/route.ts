import { after } from "next/server";
import { announceSessionChange, changeComingSession, parseSessionChangeAction } from "@/lib/session-change-server";
import { jsonError, requireSessionManager } from "@/lib/supabase-admin";

// POST /api/session-change { action: "move", sessionDate, sessionTime } | { action: "cancel" } | { action: "undo" } —
// Admin or Sub-admin: moves this week's session to another day, cancels it, or takes the change back. The check-in
// starts again; the group hears about it from the bot. Members read table session_changes directly.
export async function POST(request: Request) {
  try {
    const { admin, profile } = await requireSessionManager(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const result = await changeComingSession(admin, parseSessionChangeAction(body), profile.id);
    after(() => announceSessionChange(result).catch((failure) => console.error("Zalo: session change announcement failed", failure)));
    return Response.json({ ok: true, message: result.message });
  } catch (error) {
    return jsonError(error);
  }
}

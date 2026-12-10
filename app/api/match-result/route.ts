import { recalculateEloIfAvailable } from "@/lib/elo/server";
import { deleteMatchResult } from "@/lib/match-result";
import { saveMatchScore, type MatchScore } from "@/lib/match-score-server";
import { refreshAiAfterScores } from "@/lib/ai-refresh";
import { clearSessionRecap } from "@/lib/session-recap";
import { jsonError, requireScoreManager } from "@/lib/supabase-admin";
import { after } from "next/server";
import { announceSessionResults } from "@/lib/zalo-announce";

// The AI comments that follow the results are brought up to date after the reply (lib/ai-refresh.ts), which can take a
// while when several of them changed.
export const maxDuration = 300;

type Body = MatchScore;

export async function POST(request: Request) {
  try {
    const { admin } = await requireScoreManager(request);
    const body = await request.json() as Body;
    const { completed, justCompleted, eloUpdated, refreshAi } = await saveMatchScore(admin, body);
    if (justCompleted) after(() => announceSessionResults(admin, body.sessionId!).catch((error) => console.error("Zalo: results announcement failed", error)));
    after(refreshAi);
    return Response.json({ ok: true, completed, eloUpdated });
  } catch (error) {
    return jsonError(error);
  }
}

// DELETE /api/match-result { sessionId, matchNo } — takes a saved result back out; see deleteMatchResult.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireScoreManager(request);
    const body = await request.json().catch(() => ({})) as Body;
    if (!body.sessionId || !Number.isInteger(body.matchNo) || Number(body.matchNo) < 1) return Response.json({ error: "Thiếu dữ liệu trận đấu." }, { status: 400 });

    const result = await deleteMatchResult(admin, { sessionId: body.sessionId, matchNo: body.matchNo, totalMatches: body.totalMatches }, { recalculateElo: () => recalculateEloIfAvailable(admin) });
    if (result.error) return Response.json({ error: result.error }, { status: result.status });
    // The session is no longer complete, so its review goes; the other comments follow the results without this match.
    after(async () => {
      await clearSessionRecap(admin, body.sessionId!).catch((error) => console.error("session recap clear failed", error));
      await refreshAiAfterScores(admin, { sessionId: body.sessionId! });
    });
    return Response.json({ ok: true, completed: false, eloUpdated: result.eloUpdated !== false });
  } catch (error) {
    return jsonError(error);
  }
}

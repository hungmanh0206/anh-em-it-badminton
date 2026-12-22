import { after } from "next/server";
import { homeSessionDateKey, normalizeSessionDateKey } from "@/lib/session-dates";
import { ApiError, jsonError, requireSessionManager } from "@/lib/supabase-admin";
import { parseVenue, VENUE_DEFAULT_KEY } from "@/lib/venue";
import { comingSessionKey, sessionVenue } from "@/lib/venue-server";
import { announceVenueChange } from "@/lib/zalo-announce";

const vietnamNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
const sessionKey = () => normalizeSessionDateKey(homeSessionDateKey(vietnamNow()));
// Every column: the court number comes with migration 029.
const columns = "*";

// The screen names the session it shows; one left open since last week must not change this week's court.
const assertCurrentSession = (sessionDate: unknown) => {
  if (sessionDate !== sessionKey()) throw new ApiError(409, "Buổi chơi đã sang tuần mới. Tải lại trang rồi thử lại.");
};

// POST /api/venue { scope: "session" | "default", sessionDate, name, address, mapUrl } — Admin or Sub-admin: the court of
// the session on the home screen only, or the usual court. Members read table club_venues directly.
export async function POST(request: Request) {
  try {
    const { admin, profile } = await requireSessionManager(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (body.scope !== "session" && body.scope !== "default") throw new ApiError(400, "Chọn sân cho buổi này hay sân mặc định.");
    if (body.scope === "session") assertCurrentSession(body.sessionDate);
    const parsed = parseVenue(body);
    if (parsed.error !== null) throw new ApiError(400, parsed.error);
    const before = await sessionVenue(admin, comingSessionKey());
    const row = { key: body.scope === "default" ? VENUE_DEFAULT_KEY : sessionKey(), ...parsed.venue, updated_at: new Date().toISOString(), updated_by: profile.id };
    let { data, error } = await admin.from("club_venues").upsert(row).select(columns).single();
    // Before migration 029 there is no court number column: saved without it, unless one was typed.
    if (error && /court/.test(error.message ?? "")) {
      if (parsed.venue.court) throw new ApiError(409, "Chưa lưu được số sân: Admin cần chạy migration 029 trong Supabase trước. Xóa số sân để lưu phần còn lại.");
      const { court: _court, ...withoutCourt } = row;
      void _court;
      ({ data, error } = await admin.from("club_venues").upsert(withoutCourt).select(columns).single());
    }
    if (error) throw error;
    after(() => announceVenueChange(admin, before).catch((failure) => console.error("Zalo: court announcement failed", failure)));
    return Response.json({ ok: true, venue: data });
  } catch (error) {
    return jsonError(error);
  }
}

// DELETE /api/venue { sessionDate } — Admin or Sub-admin: the session goes back to the usual court.
export async function DELETE(request: Request) {
  try {
    const { admin } = await requireSessionManager(request);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    assertCurrentSession(body.sessionDate);
    const before = await sessionVenue(admin, comingSessionKey());
    const { error } = await admin.from("club_venues").delete().eq("key", sessionKey());
    if (error) throw error;
    after(() => announceVenueChange(admin, before).catch((failure) => console.error("Zalo: court announcement failed", failure)));
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

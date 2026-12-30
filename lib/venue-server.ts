// The court of a session, as the Zalo bot and the AI say it. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSessionDateKey, sessionTimeFor, targetSessionDateKey } from "@/lib/session-dates";
import { courtLabel, VENUE_DEFAULT_KEY, venueForSession, venueMapUrl, type VenueRow } from "@/lib/venue";

/** The court of the session on `date` and its directions link; null while no court is saved (or before migration 028). */
export async function sessionVenue(admin: SupabaseClient, date: string) {
  // Every column: the court number comes with migration 029, and reading still works before it.
  const { data, error } = await admin.from("club_venues").select("*").in("key", [VENUE_DEFAULT_KEY, date]);
  if (error) {
    console.error("Could not read the court", error.code ?? "unknown");
    return null;
  }
  const rows = (data ?? []) as VenueRow[];
  const venue = venueForSession(rows, date);
  return venue && { ...venue, courtText: courtLabel(venue.court), link: venueMapUrl(venue), usual: rows.find((row) => row.key === VENUE_DEFAULT_KEY)?.name };
}

export const comingSessionKey = () => normalizeSessionDateKey(targetSessionDateKey(new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }))));

/** One line to end a reminder with, its line break included; empty while no court is saved. */
export async function venueReminderLine(admin: SupabaseClient, date: string) {
  const venue = await sessionVenue(admin, date);
  return venue ? `\n${venue.changed ? "Buổi này ĐỔI SÂN" : "Sân"}: ${venue.name}${venue.courtText ? ` (${venue.courtText})` : ""}, ${venue.address}. Google Maps: ${venue.link}` : "";
}

/** The bot's answer to «đánh sân nào», «địa chỉ sân», «cho xin link map sân»… */
export async function venueReply(admin: SupabaseClient, date = comingSessionKey()) {
  const venue = await sessionVenue(admin, date);
  const day = date.split("-").reverse().join("/");
  if (!venue) return "Trong app chưa có thông tin sân. Admin / Sub-admin thêm ở Trang chủ, bấm «Thêm sân», là mình trả lời được ngay.";
  return [
    `Buổi ${day}, ${sessionTimeFor(date)}${venue.changed ? `, ĐỔI SÂN (không đánh ở ${venue.usual} như mọi khi)` : ""}:`,
    `• Sân: ${venue.name}`,
    `• Số sân: ${venue.courtText || "chưa nhập (Admin / Sub-admin thêm ở Trang chủ, nút bút trên thẻ sân)"}`,
    `• Địa chỉ: ${venue.address}`,
    `• Google Maps: ${venue.link}`,
  ].join("\n");
}

/** The same facts for the AI that answers free questions. */
export async function venueFacts(admin: SupabaseClient) {
  const date = comingSessionKey();
  const venue = await sessionVenue(admin, date);
  const day = date.split("-").reverse().join("/");
  return venue
    ? `SÂN THI ĐẤU buổi tới (${day}, ${sessionTimeFor(date)}): ${venue.name}, ${venue.courtText ? `đánh ở ${venue.courtText}` : "số sân CHƯA nhập trong app (Admin / Sub-admin thêm bằng nút bút trên thẻ sân ở Trang chủ)"}. Địa chỉ: ${venue.address}. Link Google Maps: ${venue.link} . Ai hỏi về sân thì LUÔN trả lời đủ: tên sân, số sân (hoặc nói rõ là chưa nhập, không được đoán), địa chỉ, và link Google Maps ghi nguyên văn.${venue.changed ? ` Buổi này đổi sân; sân mọi khi là ${venue.usual}.` : " Đây là sân mọi khi."} Không biết sân của các buổi trước.`
    : "SÂN THI ĐẤU: app chưa có thông tin sân; Admin / Sub-admin thêm ở Trang chủ, nút «Thêm sân».";
}

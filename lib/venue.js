// The court a session is played on: shared by the app, POST /api/venue and the Zalo reminder.
// Table club_venues: the row 'default' is the usual court, a row per session date replaces it for that session only.

export const VENUE_DEFAULT_KEY = "default";
export const VENUE_NAME_MAX = 80;
export const VENUE_ADDRESS_MAX = 200;
export const VENUE_COURT_MAX = 20;

/** @typedef {{ key: string, name: string, address: string, map_url: string | null, court?: string | null }} VenueRow */

/** The court number as people say it: «3» → «Sân 3», «3, 4» → «Sân 3, 4», «sân A2» stays. Empty when there is none.
 * @param {string | null | undefined} court */
export const courtLabel = (court) => {
  const text = String(court ?? "").replace(/\s+/g, " ").trim();
  return !text ? "" : /^sân\b/i.test(text) ? `Sân${text.slice(3)}` : `Sân ${text}`;
};

const clean = (/** @type {unknown} */ value) => String(value ?? "").replace(/\s+/g, " ").trim();

const isGoogleMapsUrl = (/** @type {URL} */ url) => {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === "maps.app.goo.gl") return true;
  if (host === "goo.gl") return url.pathname.startsWith("/maps");
  if (/^maps\.google\.(com|com\.vn)$/.test(host)) return true;
  return /^(www\.)?google\.(com|com\.vn)$/.test(host) && url.pathname.startsWith("/maps");
};

/** The Google Maps link in what was pasted (the Maps app shares "name + address + link"); null when there is none.
 * @param {unknown} text @returns {string | null} */
export function googleMapsUrl(text) {
  const found = String(text ?? "").match(/https?:\/\/\S+/i)?.[0];
  if (!found) return null;
  try {
    const url = new URL(found.replace(/^http:/i, "https:"));
    return isGoogleMapsUrl(url) && url.href.length <= 1000 ? url.href : null;
  } catch {
    return null;
  }
}

/** Checks the form's fields, for the form and the server alike.
 * @param {{ name?: unknown, address?: unknown, mapUrl?: unknown, court?: unknown }} input
 * @returns {{ error: string } | { error: null, venue: { name: string, address: string, map_url: string | null, court: string | null } }} */
export function parseVenue(input) {
  const name = clean(input.name);
  const address = clean(input.address);
  const link = clean(input.mapUrl);
  const court = clean(input.court).replace(/^sân\s*/i, "");
  if (!name) return { error: "Nhập tên sân." };
  if (name.length > VENUE_NAME_MAX) return { error: `Tên sân tối đa ${VENUE_NAME_MAX} ký tự.` };
  if (!address) return { error: "Nhập địa chỉ sân." };
  if (address.length > VENUE_ADDRESS_MAX) return { error: `Địa chỉ tối đa ${VENUE_ADDRESS_MAX} ký tự.` };
  if (court.length > VENUE_COURT_MAX) return { error: `Số sân tối đa ${VENUE_COURT_MAX} ký tự.` };
  const map_url = googleMapsUrl(link);
  if (link && !map_url) return { error: "Link chưa đúng. Dán link chia sẻ từ Google Maps, hoặc để trống." };
  return { error: null, venue: { name, address, map_url, court: court || null } };
}

/** The court of `sessionDate`, and whether it replaces the usual one.
 * @param {VenueRow[]} rows @param {string} sessionDate @returns {(VenueRow & { changed: boolean }) | null} */
export function venueForSession(rows, sessionDate) {
  const usual = rows.find((row) => row.key === VENUE_DEFAULT_KEY);
  const own = rows.find((row) => row.key === sessionDate);
  if (own) return { ...own, changed: Boolean(usual) };
  return usual ? { ...usual, changed: false } : null;
}

/** True when a session that already had a court is now played somewhere else, another court number included: the first
 * court saved, or only a new link, moves nobody.
 * @param {{ name: string, address: string, court?: string | null } | null} before @param {{ name: string, address: string, court?: string | null } | null} after */
export const venueMoved = (before, after) => Boolean(before && after
  && (before.name !== after.name || before.address !== after.address || (before.court ?? "") !== (after.court ?? "")));

/** Where «Chỉ đường» goes: the saved link, or a Maps search for the name and address.
 * @param {{ name: string, address: string, map_url?: string | null }} venue */
export const venueMapUrl = (venue) => googleMapsUrl(venue.map_url)
  ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.name}, ${venue.address}`)}`;

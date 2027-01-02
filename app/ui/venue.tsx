"use client";

import { onAppResume } from "@/app/ui/live";
import { useCallback, useEffect, useState } from "react";
import { backdropDismissProps } from "@/app/ui/modal";
import { supabase } from "@/lib/supabase";
import { courtLabel, parseVenue, VENUE_ADDRESS_MAX, VENUE_COURT_MAX, VENUE_DEFAULT_KEY, VENUE_NAME_MAX, venueForSession, venueMapUrl } from "@/lib/venue";

export type VenueRow = { key: string; name: string; address: string; map_url: string | null; court?: string | null };
export type SessionVenue = VenueRow & { changed: boolean };
type VenueScope = "session" | "default";

let channelSeq = 0;

/** The club's courts (the usual one and the session's own), live. `ready` is false until they are read, and stays so
 *  before migration 028, when the Home card shows nothing about the court. */
export function useVenues(sessionDate: string, signedIn: boolean) {
  const [rows, setRows] = useState<VenueRow[]>([]);
  const [ready, setReady] = useState(!supabase);

  const reload = useCallback(async () => {
    if (!supabase) return;
    // Every column: the court number comes with migration 029, and reading still works before it.
    const { data, error } = await supabase.from("club_venues").select("*").in("key", [VENUE_DEFAULT_KEY, sessionDate]);
    if (error) return;
    setRows(data as VenueRow[]);
    setReady(true);
  }, [sessionDate]);

  useEffect(() => {
    if (!supabase || !signedIn) return;
    const client = supabase;
    const channel = client.channel(`club-venues-live-${++channelSeq}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "club_venues" }, () => { void reload(); })
      // Also after a reconnect, for what changed meanwhile.
      .subscribe((status) => { if (status === "SUBSCRIBED") void reload(); });
    window.queueMicrotask(() => { void reload(); });
    const stopResume = onAppResume(() => { void reload(); });
    return () => { stopResume(); void client.removeChannel(channel); };
  }, [reload, signedIn]);

  // Both throw an Error with the message to show.
  const send = async (method: "POST" | "DELETE", body: Record<string, unknown>) => {
    const { data } = await supabase!.auth.getSession();
    if (!data.session) throw new Error("Bạn cần đăng nhập lại.");
    let response: Response;
    try {
      response = await fetch("/api/venue", { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ ...body, sessionDate }) });
    } catch {
      throw new Error("Không lưu được. Kiểm tra mạng rồi thử lại.");
    }
    const payload = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(payload.error || "Không lưu được sân thi đấu.");
    await reload();
  };
  const save = async (scope: VenueScope, input: { name: string; address: string; mapUrl: string; court: string }) => {
    const parsed = parseVenue(input);
    if (parsed.error !== null) throw new Error(parsed.error);
    if (supabase) return send("POST", { scope, ...input });
    const key = scope === "default" ? VENUE_DEFAULT_KEY : sessionDate;
    setRows((current) => [...current.filter((row) => row.key !== key), { key, ...parsed.venue }]);
  };
  const useUsual = async () => {
    if (supabase) return send("DELETE", {});
    setRows((current) => current.filter((row) => row.key !== sessionDate));
  };

  return {
    ready,
    venue: venueForSession(rows, sessionDate) as SessionVenue | null,
    usual: rows.find((row) => row.key === VENUE_DEFAULT_KEY) ?? null,
    own: rows.find((row) => row.key === sessionDate) ?? null,
    save,
    useUsual,
  };
}

const PenIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
const DirectionsIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.5l7.500 3L13.500 21z" /></svg>;
const PinIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z" /><circle cx="12" cy="9.500" r="2.500" /></svg>;

const HomeIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></svg>;
const CalendarIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M8 3v4M16 3v4" /></svg>;
const CheckIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7" /></svg>;

/** A drawn map (not the court's real surroundings) with a gold pin, fading into the card behind the text. */
function MapArt({ pinned }: { pinned: boolean }) {
  return <div className="venue-map" aria-hidden="true">
    <svg className="venue-streets" viewBox="0 0 320 120" preserveAspectRatio="xMidYMid slice">
      <rect width="320" height="120" fill="var(--venue-land)" />
      <path d="M-10 96C60 78 96 124 170 104S280 84 340 108V140H-10z" fill="var(--venue-water)" />
      <rect x="196" y="10" width="54" height="34" rx="6" fill="var(--venue-park)" />
      <g fill="var(--venue-block)"><rect x="96" y="12" width="30" height="20" rx="4" /><rect x="112" y="66" width="28" height="20" rx="4" /><rect x="182" y="64" width="36" height="20" rx="4" /><rect x="40" y="20" width="36" height="24" rx="4" /><rect x="262" y="54" width="36" height="22" rx="4" /></g>
      <g fill="none" stroke="var(--venue-road)" strokeLinecap="round"><path d="M-10 58H330" strokeWidth="9" /><path d="M86-10V92M232-10 222 94" strokeWidth="7" /><path d="M160-10V130" strokeWidth="9" /><path d="M10-10 60 130M300-10 254 130" strokeWidth="5" /></g>
      {pinned && <path d="M86 100V58H160" fill="none" stroke="#f0a800" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
    {pinned && <svg className="venue-pin" viewBox="0 0 34 42">
      <defs>
        <linearGradient id="venue-pin-gold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffe9a0" /><stop offset=".45" stopColor="#ffb700" /><stop offset="1" stopColor="#b97400" /></linearGradient>
        <radialGradient id="venue-pin-core" cx=".35" cy=".3" r=".9"><stop stopColor="#a78bfa" /><stop offset="1" stopColor="#4c1d95" /></radialGradient>
      </defs>
      <path d="M17 41C10 31 2 25 2 16a15 15 0 0 1 30 0c0 9-8 15-15 25z" fill="url(#venue-pin-gold)" />
      <circle cx="17" cy="16" r="6.500" fill="url(#venue-pin-core)" />
      <path d="M7 12a11 11 0 0 1 8-7" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="2" strokeLinecap="round" />
    </svg>}
  </div>;
}

/** Home's session card: where the session is played. Without a court yet, only a manager sees it, to add one. */
export function VenueCard({ venue, canManage, onEdit }: { venue: SessionVenue | null; canManage: boolean; onEdit: () => void }) {
  if (!venue && !canManage) return null;
  return <div className={`venue-card${venue?.changed ? " is-changed" : ""}`}>
    <MapArt pinned={Boolean(venue)} />
    <div className="venue-text">
      <span className="venue-label">{venue?.changed ? "Đổi sân buổi này" : "Sân thi đấu"}{venue?.court && <><i className="venue-label-dot" aria-hidden="true">·</i>{courtLabel(venue.court)}</>}</span>
      <b className="venue-name">{venue?.name ?? "Chưa có sân"}</b>
      {venue
        ? <a className="venue-address is-link" href={venueMapUrl(venue)} target="_blank" rel="noopener noreferrer" aria-label={`Chỉ đường tới ${venue.name}: ${venue.address}`} title="Chỉ đường">{venue.address}<DirectionsIcon /></a>
        : <span className="venue-address">Thêm sân để mọi người biết chỗ chơi</span>}
    </div>
    {/* The drawn map opens the directions too: a larger place to tap than the address line. */}
    {venue && <a className="venue-map-link" href={venueMapUrl(venue)} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true" title="Chỉ đường" />}
    {canManage && <div className="venue-buttons">
      {venue
        ? <button type="button" className="venue-edit" onClick={onEdit} aria-label="Sửa sân thi đấu" title="Sửa sân thi đấu"><PenIcon /></button>
        : <button type="button" className="venue-go is-add" onClick={onEdit}><span>Thêm sân</span></button>}
    </div>}
  </div>;
}

/** One line in the check-in window: when and where. */
export function VenueLine({ venue, time }: { venue: SessionVenue; time: string }) {
  return <div className={`venue-line${venue.changed ? " is-changed" : ""}`}><PinIcon /><span>{time} · <b>{venue.name}</b>{venue.court && <> · <b>{courtLabel(venue.court)}</b></>}{venue.changed && <em>Đổi sân</em>}</span></div>;
}

const formOf = (row: VenueRow | null) => ({ name: row?.name ?? "", court: row?.court ?? "", address: row?.address ?? "", mapUrl: row?.map_url ?? "" });

/** Admin / Sub-admin: the court of this session only, or the usual one. */
export function VenueModal({ when, usual, own, onSave, onUseUsual, onClose }: {
  when: string;
  usual: VenueRow | null;
  own: VenueRow | null;
  onSave: (scope: VenueScope, input: { name: string; address: string; mapUrl: string; court: string }) => Promise<void>;
  onUseUsual: () => Promise<void>;
  onClose: () => void;
}) {
  // The first court added is the usual one.
  const [scope, setScope] = useState<VenueScope>(usual ? "session" : "default");
  const [forms, setForms] = useState(() => ({ session: formOf(own), default: formOf(usual) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = forms[scope];
  const edit = (field: "name" | "court" | "address" | "mapUrl") => (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    setForms((current) => ({ ...current, [scope]: { ...current[scope], [field]: value } }));
    setError("");
  };
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); onClose(); } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không lưu được sân thi đấu.");
      setBusy(false);
    }
  };
  const close = () => { if (!busy) onClose(); };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Sân thi đấu" {...backdropDismissProps(close)}>
    <form className="checkin-modal venue-modal" noValidate onSubmit={(event) => { event.preventDefault(); void run(() => onSave(scope, form)); }}>
      <button type="button" className="modal-close" onClick={close} aria-label="Đóng">×</button>
      <h2>Sân thi đấu</h2>
      <p className="venue-when">Bạn muốn sửa sân cho buổi nào?</p>
      <div className="venue-scope" role="group" aria-label="Áp dụng cho">
        {([["default", "Sân mặc định", "Cho mọi buổi", <HomeIcon key="icon" />], ["session", "Chỉ buổi này", when, <CalendarIcon key="icon" />]] as const).map(([value, label, note, icon]) => <button type="button" key={value} aria-pressed={scope === value} disabled={busy} onClick={() => { setScope(value); setError(""); }}>
          {icon}<b>{label}</b><small>{note}</small>{scope === value && <i className="venue-check"><CheckIcon /></i>}
        </button>)}
      </div>
      <div className="venue-field-row">
        <label className="venue-field"><span>Tên sân</span><input value={form.name} onChange={edit("name")} maxLength={VENUE_NAME_MAX} placeholder="Ví dụ: Sân cầu lông ABC" disabled={busy} autoComplete="off" /></label>
        <label className="venue-field venue-court-field"><span>Số sân</span><input value={form.court} onChange={edit("court")} maxLength={VENUE_COURT_MAX} placeholder="VD: 3" disabled={busy} autoComplete="off" /></label>
      </div>
      <label className="venue-field"><span>Địa chỉ</span><input value={form.address} onChange={edit("address")} maxLength={VENUE_ADDRESS_MAX} placeholder="Số nhà, đường, phường" disabled={busy} autoComplete="off" /></label>
      <label className="venue-field"><span>Link Google Maps <i>(không bắt buộc)</i></span><input value={form.mapUrl} onChange={edit("mapUrl")} inputMode="url" placeholder="Dán link chia sẻ từ Google Maps" disabled={busy} autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
      {error && <p className="venue-error" role="alert">{error}</p>}
      {scope === "session" && own && usual && <button type="button" className="venue-usual" disabled={busy} onClick={() => void run(onUseUsual)}>Dùng lại sân mặc định: {usual.name}</button>}
      <div className="venue-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>Hủy</button><button type="submit" className="primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button></div>
    </form>
  </div>;
}

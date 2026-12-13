"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

// The sign-in screen: a night (dark theme) or daylight (light theme) hall with a badminton court drawn to BWF
// measurements on the left, the form on the right; on phones the court sits on top and the form slides up over it.
// Styles: app/login.css (classes start "lg-").

// Court measurements in metres. x runs across the court (0 = centre), z along it (0 = the near baseline), y up.
const LENGTH = 13.4, WIDTH = 6.1, HALF = LENGTH / 2, LINE = 0.04;
const SINGLES_IN = 0.46, SHORT_SERVICE = 1.98, LONG_SERVICE_DOUBLES = 0.76;
const NET_AT_POSTS = 1.55, NET_AT_CENTRE = 1.524, NET_DEPTH = 0.76;

type Pt = [number, number];

/** Below this the screen centres the form on the hall instead of setting them side by side (keep in step with login.css). */
const COMPACT = "(max-width: 1199px)";

/** The court as SVG markup for a box `w` × `h`, seen by a pinhole camera standing behind the near baseline. */
function courtSvg(w: number, h: number, compact: boolean) {
  // The near baseline spans `span` of the width at `nearY`; the far baseline lies at `farY`. Side by side with the
  // form (large screens) the court fills the lower half of its column; behind the centred card (tablets, phones)
  // it runs from a little above the middle to the bottom edge, so it shows around and through the card.
  const narrow = w < 600;
  const span = compact ? (narrow ? 1.25 : w > h ? 0.62 : 0.95) : 0.92;
  const nearY = h * (compact ? 1.04 : 0.97), farY = h * (compact ? 0.5 : 0.53);
  const d0 = 7, d1 = d0 + LENGTH;
  const f = (span * w * d0) / WIDTH;
  const k = (nearY - farY) / (1 / d0 - 1 / d1);
  const camH = k / f, horizon = farY - k / d1, cx = w / 2;
  const P = (x: number, z: number, y = 0): Pt => [cx + (f * x) / (d0 + z), horizon + (f * (camH - y)) / (d0 + z)];
  const fmt = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const poly = (pts: Pt[], cls: string) => `<polygon class="${cls}" points="${fmt(pts)}"/>`;
  const rect = (x1: number, x2: number, z1: number, z2: number, cls: string) => poly([P(x1, z1), P(x2, z1), P(x2, z2), P(x1, z2)], cls);

  const xs = WIDTH / 2;
  let s = `<defs>
    <linearGradient id="lg-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="lg-floor-fade"/><stop offset=".35" class="lg-floor-far"/><stop offset="1" class="lg-floor-near"/></linearGradient>
    <radialGradient id="lg-sheen" cx="50%" cy="35%" r="60%"><stop offset="0" class="lg-sheen"/><stop offset="1" class="lg-sheen-out"/></radialGradient>
  </defs>`;
  // Hall floor, run-off and playing surface.
  s += `<polygon fill="url(#lg-floor)" points="${fmt([P(-30, -6), P(30, -6), P(30, LENGTH + 5), P(-30, LENGTH + 5)])}"/>`;
  s += rect(-xs - 0.9, xs + 0.9, -1.4, LENGTH + 1.4, "lg-runoff");
  s += rect(-xs, xs, 0, LENGTH, "lg-surface");
  s += `<polygon fill="url(#lg-sheen)" points="${fmt([P(-xs - 0.9, -1.4), P(xs + 0.9, -1.4), P(xs + 0.9, LENGTH + 1.4), P(-xs - 0.9, LENGTH + 1.4)])}"/>`;

  // Lines, 40 mm wide, inside the measurements.
  const across = (z: number) => rect(-xs, xs, z, z + LINE, "lg-line");
  const along = (x: number, z1: number, z2: number) => rect(x, x + LINE, z1, z2, "lg-line");
  s += across(0) + across(LENGTH - LINE);                                                  // baselines
  s += across(LONG_SERVICE_DOUBLES - LINE) + across(LENGTH - LONG_SERVICE_DOUBLES);        // doubles long service lines
  s += across(HALF - SHORT_SERVICE - LINE) + across(HALF + SHORT_SERVICE);                 // short service lines
  s += along(-xs, 0, LENGTH) + along(xs - LINE, 0, LENGTH);                                // doubles sidelines
  s += along(-xs + SINGLES_IN, 0, LENGTH) + along(xs - SINGLES_IN - LINE, 0, LENGTH);      // singles sidelines
  s += along(-LINE / 2, 0, HALF - SHORT_SERVICE) + along(-LINE / 2, HALF + SHORT_SERVICE, LENGTH); // centre lines

  // The net: posts on the doubles sidelines, mesh 0.76 m deep, white tape on top, sagging towards the middle.
  const top = (x: number) => NET_AT_CENTRE + (NET_AT_POSTS - NET_AT_CENTRE) * (x / xs) ** 2;
  s += poly([P(-xs, HALF), P(xs, HALF), P(xs + 0.1, HALF + 0.25), P(-xs - 0.1, HALF + 0.25)], "lg-net-shadow");
  let mesh = "";
  const seg = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  for (let x = -xs; x <= xs + 1e-6; x += 0.12) mesh += seg([P(x, HALF, top(x) - NET_DEPTH), P(x, HALF, top(x))]);
  const steps: number[] = [];
  for (let x = -xs; x <= xs + 1e-6; x += 0.25) steps.push(x);
  for (let y = 0; y <= NET_DEPTH + 1e-6; y += 0.09) mesh += seg(steps.map((x) => P(x, HALF, top(x) - NET_DEPTH + y)));
  s += `<path class="lg-net" d="${mesh}" stroke-width="${Math.max(0.5, (f * 0.006) / (d0 + HALF)).toFixed(2)}"/>`;
  s += poly([...steps.map((x) => P(x, HALF, top(x))), ...[...steps].reverse().map((x) => P(x, HALF, top(x) - 0.075))], "lg-tape");
  const postWidth = Math.max(2, (f * 0.05) / (d0 + HALF)).toFixed(1);
  [-xs, xs].forEach((x) => {
    const [a, b] = [P(x, HALF), P(x, HALF, NET_AT_POSTS + 0.02)];
    s += `<line class="lg-post" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke-width="${postWidth}"/>`;
  });
  return s;
}

const FIRST_W = 390, FIRST_H = 844;
const FIRST_COURT = courtSvg(FIRST_W, FIRST_H, true);

type CourtSize = { w: number; h: number; compact: boolean };

function Court() {
  const ref = useRef<SVGSVGElement>(null);
  // The drawing lives in React state, never written into the page behind React's back: any re-render (a key typed in
  // the form) then keeps the court drawn for the real size instead of putting the first, phone-sized drawing back.
  const [size, setSize] = useState<CourtSize | null>(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (!width || !height) return;
      const next = { w: Math.round(width), h: Math.round(height), compact: window.matchMedia(COMPACT).matches };
      setSize((current) => (current && current.w === next.w && current.h === next.h && current.compact === next.compact ? current : next));
    };
    // Measured before the first paint, so the real drawing is what shows.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const svg = useMemo(() => (size ? courtSvg(size.w, size.h, size.compact) : FIRST_COURT), [size]);
  // Until measured (and on the server) it is drawn for a phone held upright, so the court is there from the first paint
  // (the loading screen shows before the app's script has run); other screens keep it hidden until then (app/login.css).
  return <svg ref={ref} className="lg-court" aria-hidden="true" data-drawn={size ? "" : undefined}
    viewBox={size ? `0 0 ${size.w} ${size.h}` : `0 0 ${FIRST_W} ${FIRST_H}`} preserveAspectRatio="xMidYMax slice" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const Icon = ({ d }: { d: ReactNode }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const USER = <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>;
const LOCK = <><rect x="4.5" y="10.5" width="15" height="10.5" rx="3" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>;
const EYE = <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>;
const EYE_OFF = <><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.2 6.2A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.8-1.9" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></>;
const ARROW = <path d="M5 12h14M13 6l6 6-6 6" strokeWidth="2.6" />;

/** The hall and court around whatever the right-hand side shows (the form, or the session being restored). */
export function LoginShell({ children }: { children: ReactNode }) {
  return <main className="lg-page">
    <div className="lg-hall" aria-hidden="true">
      <Court />
      <span className="lg-trail" />
      <img className="lg-shuttle" src="/club-logo.png" alt="" />
    </div>
    <div className="lg-intro" aria-hidden="true">
      <div className="lg-brand"><img src="/club-logo.png" alt="" /><div><b>ANH EM IT</b><small>BADMINTON CLUB</small></div></div>
      <div className="lg-headline"><h2>Thứ Bảy này, <br /><em>ai lên ngôi?</em></h2><p>Điểm danh, bốc thăm, ghi điểm và đua ELO cùng anh em mỗi tuần.</p></div>
    </div>
    <section className="lg-side">{children}</section>
  </main>;
}

/** While the saved session is restored: a spinner under the headline (on phones without a card, kept above the court). */
export function LoginRestoring() {
  return <LoginShell><div className="lg-restoring" role="status"><i className="lg-spinner" aria-hidden="true" /><p>Đang khôi phục phiên đăng nhập...</p></div></LoginShell>;
}

export function LoginScreen({ onSubmit, error }: {
  onSubmit: (username: string, password: string, remember: boolean) => void | Promise<void>;
  error: string;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try { await onSubmit(username, password, remember); } finally { setBusy(false); }
  };
  return <LoginShell>
    <form className="lg-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="lg-title"><p className="lg-eyebrow">XIN CHÀO!</p><h1>Vào sân thôi 🏸</h1><p>Đăng nhập để điểm danh và theo dõi lịch thi đấu.</p></div>
      <label className="lg-label">Tên đăng nhập
        <span className="lg-field"><Icon d={USER} /><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Nhập tên đăng nhập" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></span>
      </label>
      <label className="lg-label">Mật khẩu
        <span className="lg-field"><Icon d={LOCK} /><input type={reveal ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Nhập mật khẩu" autoComplete="current-password" />
          <button type="button" className="lg-reveal" onClick={() => setReveal(!reveal)} aria-label={reveal ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={reveal}><Icon d={reveal ? EYE_OFF : EYE} /></button>
        </span>
      </label>
      <label className="lg-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Ghi nhớ đăng nhập</label>
      {error && !busy && <p className="lg-error" role="alert">{error}</p>}
      <button className="lg-submit" type="submit" disabled={busy} aria-busy={busy}>{busy ? "Đang đăng nhập..." : <>Đăng nhập <Icon d={ARROW} /></>}</button>
    </form>
  </LoginShell>;
}

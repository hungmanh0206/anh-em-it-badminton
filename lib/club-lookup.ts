// Exact lookups for "Hỏi AI" and the Zalo bot. The model is good at reading a question and bad at counting through
// hundreds of matches, so it first plans which lookups the question needs (a member in a date range, two members
// against or with each other, a top list, one session, an ELO history), the code works them out exactly from the
// club's data, and the answer is written from those results. Server only.
import { chatWithAI, type ChatTurn } from "@/lib/ai-writer";
import { normalizeZaloText } from "@/lib/zalo-command";
import type { loadStatsPayload } from "@/lib/stats-server";

type Payload = Awaited<ReturnType<typeof loadStatsPayload>>;
type Match = { date: string; no: number; a: string[]; b: string[]; sa: number; sb: number };
type Session = { date: string; present: string[] };
type EloPoint = { date: string; r: Record<string, number> };
type Range = { from?: string; to?: string };
type Lookup = Range & { tool: string; member?: string; other?: string; metric?: string; date?: string; limit?: number };

const vnDate = (key: string) => key.split("-").reverse().join("/");
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const percent = (w: number, m: number) => (m ? `${Math.round((w / m) * 100)}%` : "0%");
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

const PLANNER = `NHIỆM VỤ LẬP KẾ HOẠCH TRA CỨU (bỏ qua giọng văn, chỉ trả về JSON).
Đọc câu hỏi cuối của thành viên CLB cầu lông (có thể là câu hỏi tiếp nối hội thoại) và chọn tối đa 4 phép tra cứu để code tính CHÍNH XÁC số liệu cần cho câu trả lời.

Các phép tra (tên thành viên ghi đúng như DANH SÁCH THÀNH VIÊN; "from"/"to" là ngày YYYY-MM-DD, bỏ trống nếu là toàn bộ thời gian):
- {"tool":"member","member":"Tên","from":"...","to":"..."}: thành tích một người (trận, thắng thua, hiệu số, chuỗi, cặp hợp nhất, đối thủ khó nhất, số buổi có mặt, 5 trận gần nhất, ELO đầu và cuối kỳ).
- {"tool":"versus","member":"A","other":"B","from":"...","to":"..."}: A và B khi đối đầu (khác đội) và khi đánh cặp (cùng đội), kèm danh sách trận.
- {"tool":"top","metric":"wins|win_rate|matches|point_diff|attendance|elo_gain|pairs","from":"...","to":"...","limit":5}: bảng top trong khoảng thời gian.
- {"tool":"session","date":"YYYY-MM-DD"}: một buổi (ai có mặt, từng trận và tỉ số). Bỏ trống date = buổi gần nhất.
- {"tool":"elo","member":"Tên","from":"...","to":"..."}: ELO của một người sau từng buổi.

Quy tắc:
- "tôi", "mình", "em" là NGƯỜI HỎI. "tháng 10" là từ ngày 1 đến ngày cuối tháng 10 của năm gần nhất không vượt quá hôm nay. "tuần trước", "gần đây" tự đổi thành khoảng ngày.
- Câu hỏi chung chung, chào hỏi, thể lệ, hoặc dữ liệu tổng đã đủ thì trả về {"lookups":[]}.

Chỉ trả về một dòng JSON: {"lookups":[...]}`;

export function memberFinder(data: Payload) {
  const members = data.members as { id: string; name: string; active: boolean }[];
  return (wanted: unknown) => {
    if (typeof wanted !== "string" || !wanted.trim()) return null;
    const key = normalizeZaloText(wanted);
    const exact = members.filter((m) => normalizeZaloText(m.name) === key);
    if (exact.length) return exact.find((m) => m.active) ?? exact[0];
    // People are called by their given name (the last word): "Quý" for "Nguyễn Văn Quý", when only one fits.
    const byGiven = members.filter((m) => normalizeZaloText(m.name).endsWith(` ${key}`));
    const active = byGiven.filter((m) => m.active);
    return active.length === 1 ? active[0] : byGiven.length === 1 ? byGiven[0] : null;
  };
}

function rangeLabel({ from, to }: Range) {
  if (!from && !to) return "toàn bộ thời gian";
  return `${from ? vnDate(from) : "đầu"} – ${to ? vnDate(to) : "nay"}`;
}

function within(range: Range) {
  return (date: string) => (!range.from || date >= range.from) && (!range.to || date <= range.to);
}

type Tally = { m: number; w: number; pf: number; pa: number };
const tally = (): Tally => ({ m: 0, w: 0, pf: 0, pa: 0 });
function add(t: Tally, won: boolean, pf: number, pa: number) {
  t.m += 1; if (won) t.w += 1; t.pf += pf; t.pa += pa;
}
const describe = (t: Tally) => `${t.m} trận, ${t.w} thắng ${t.m - t.w} thua (${percent(t.w, t.m)}), hiệu số ${signed(t.pf - t.pa)}`;

/** One player's side of a match: their team, partner, opponents and whether they won. */
function side(match: Match, id: string) {
  const onA = match.a.includes(id);
  if (!onA && !match.b.includes(id)) return null;
  const team = onA ? match.a : match.b;
  return { partner: team.find((x) => x !== id)!, rivals: onA ? match.b : match.a, won: onA ? match.sa > match.sb : match.sb > match.sa, pf: onA ? match.sa : match.sb, pa: onA ? match.sb : match.sa };
}

function eloAt(points: EloPoint[], id: string, date: string, before = false) {
  let value: number | undefined;
  for (const point of points) {
    if (before ? point.date >= date : point.date > date) break;
    if (typeof point.r?.[id] === "number") value = point.r[id];
  }
  return value;
}

export function runClubLookup(lookup: Lookup, data: Payload, nameOf: (id: string) => string, find: ReturnType<typeof memberFinder>, asker?: string) {
  const matches = data.matches as Match[];
  const sessions = data.sessions as Session[];
  const elo = ((data as { eloBySession?: EloPoint[] }).eloBySession ?? []);
  const range: Range = { from: isDate(lookup.from) ? lookup.from : undefined, to: isDate(lookup.to) ? lookup.to : undefined };
  const inRange = within(range);
  const label = rangeLabel(range);
  const resolve = (name: unknown) => find(typeof name === "string" && /^(?:toi|minh|em|anh|chi|tui|tao|to|t|a|e|self)$/.test(normalizeZaloText(name)) ? asker : name);
  const fmt = (m: Match) => `${vnDate(m.date)} #${m.no}: ${m.a.map(nameOf).join(" + ")} ${m.sa}-${m.sb} ${m.b.map(nameOf).join(" + ")}`;

  if (lookup.tool === "member" || lookup.tool === "elo") {
    const member = resolve(lookup.member);
    if (!member) return `Không tìm thấy thành viên "${lookup.member ?? ""}".`;
    if (lookup.tool === "elo") {
      const series = elo.filter((p) => inRange(p.date) && typeof p.r?.[member.id] === "number");
      if (!series.length) return `${member.name}: không có ELO nào trong ${label}.`;
      return `ELO của ${member.name} sau từng buổi (${label}): ${series.map((p) => `${vnDate(p.date)} ${Math.round(p.r[member.id])}`).join("; ")}.`;
    }
    const own = matches.filter((m) => inRange(m.date)).map((m) => ({ m, s: side(m, member.id) })).filter((x) => x.s) as { m: Match; s: NonNullable<ReturnType<typeof side>> }[];
    const total = tally();
    const partners = new Map<string, Tally>();
    const rivals = new Map<string, Tally>();
    let best = 0, run = 0;
    for (const { s } of own) {
      add(total, s.won, s.pf, s.pa);
      add(partners.get(s.partner) ?? partners.set(s.partner, tally()).get(s.partner)!, s.won, s.pf, s.pa);
      for (const r of s.rivals) add(rivals.get(r) ?? rivals.set(r, tally()).get(r)!, s.won, s.pf, s.pa);
      run = s.won ? run + 1 : 0; best = Math.max(best, run);
    }
    const last = own.at(-1)?.s.won;
    let current = 0;
    for (let i = own.length - 1; i >= 0 && own[i].s.won === last; i -= 1) current += 1;
    const ranked = (map: Map<string, Tally>, desc: boolean) => [...map.entries()].filter(([, t]) => t.m >= 2)
      .sort(([, x], [, y]) => (desc ? y.w / y.m - x.w / x.m : x.w / x.m - y.w / y.m) || y.m - x.m).slice(0, 3)
      .map(([id, t]) => `${nameOf(id)} (${t.w}/${t.m}, ${percent(t.w, t.m)})`).join(", ") || "chưa đủ trận";
    const present = sessions.filter((s) => inRange(s.date));
    const came = present.filter((s) => s.present.includes(member.id)).length;
    const startElo = range.from ? eloAt(elo, member.id, range.from, true) : undefined;
    const endElo = eloAt(elo, member.id, range.to ?? "9999-12-31");
    return [
      `${member.name} (${label}): ${own.length ? describe(total) : "không có trận nào"}.`,
      own.length ? `Chuỗi thắng dài nhất ${best}; hiện đang ${last ? "thắng" : "thua"} ${current} trận liền.` : "",
      `Có mặt ${came}/${present.length} buổi.`,
      own.length ? `Cặp thắng nhiều nhất (tỉ lệ): ${ranked(partners, true)}. Đối thủ khó nhất (tỉ lệ thắng của ${member.name}): ${ranked(rivals, false)}.` : "",
      typeof endElo === "number" ? `ELO ${typeof startElo === "number" ? `đầu kỳ ${Math.round(startElo)} → ` : ""}cuối kỳ ${Math.round(endElo)}${typeof startElo === "number" ? ` (${signed(Math.round(endElo - startElo))})` : ""}.` : "",
      own.length ? `5 trận gần nhất: ${own.slice(-5).map(({ m }) => fmt(m)).join("; ")}.` : "",
    ].filter(Boolean).join(" ");
  }

  if (lookup.tool === "versus") {
    const a = resolve(lookup.member), b = resolve(lookup.other);
    if (!a || !b) return `Không tìm thấy thành viên "${!a ? lookup.member ?? "" : lookup.other ?? ""}".`;
    const against = tally(), together = tally();
    const againstList: Match[] = [], togetherList: Match[] = [];
    for (const m of matches.filter((x) => inRange(x.date))) {
      const sa = side(m, a.id);
      if (!sa) continue;
      if (sa.rivals.includes(b.id)) { add(against, sa.won, sa.pf, sa.pa); againstList.push(m); }
      if (sa.partner === b.id) { add(together, sa.won, sa.pf, sa.pa); togetherList.push(m); }
    }
    return [
      `${a.name} gặp ${b.name} (${label}): ${against.m ? `${against.m} trận, ${a.name} thắng ${against.w}, ${b.name} thắng ${against.m - against.w}, hiệu số của ${a.name} ${signed(against.pf - against.pa)}` : "chưa gặp nhau"}.`,
      againstList.length ? `Các trận đối đầu gần nhất: ${againstList.slice(-5).map(fmt).join("; ")}.` : "",
      `${a.name} đánh cặp với ${b.name}: ${together.m ? describe(together) : "chưa đánh cặp"}.`,
      togetherList.length ? `Các trận cặp gần nhất: ${togetherList.slice(-3).map(fmt).join("; ")}.` : "",
    ].filter(Boolean).join(" ");
  }

  if (lookup.tool === "top") {
    const limit = Math.min(Math.max(Number(lookup.limit) || 5, 1), 10);
    const scoped = matches.filter((m) => inRange(m.date));
    const metric = lookup.metric ?? "wins";
    if (metric === "pairs") {
      const pairs = new Map<string, Tally>();
      for (const m of scoped) for (const [team, won, pf, pa] of [[m.a, m.sa > m.sb, m.sa, m.sb], [m.b, m.sb > m.sa, m.sb, m.sa]] as const) {
        const key = [...team].sort().join("|");
        add(pairs.get(key) ?? pairs.set(key, tally()).get(key)!, won, pf, pa);
      }
      const rows = [...pairs.entries()].filter(([, t]) => t.m >= 2).sort(([, x], [, y]) => y.w / y.m - x.w / x.m || y.m - x.m || (y.pf - y.pa) - (x.pf - x.pa)).slice(0, limit);
      return `Cặp đôi hiệu quả nhất (${label}, tối thiểu 2 trận): ${rows.map(([key, t], i) => `${i + 1}. ${key.split("|").map(nameOf).join(" + ")} ${describe(t)}`).join("; ") || "chưa đủ dữ liệu"}.`;
    }
    const people = new Map<string, Tally>();
    for (const m of scoped) for (const id of [...m.a, ...m.b]) {
      const s = side(m, id)!;
      add(people.get(id) ?? people.set(id, tally()).get(id)!, s.won, s.pf, s.pa);
    }
    let rows: [string, number, string][];
    if (metric === "attendance") {
      const scopedSessions = sessions.filter((s) => inRange(s.date));
      const counts = new Map<string, number>();
      scopedSessions.forEach((s) => s.present.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1)));
      rows = [...counts.entries()].map(([id, n]) => [id, n, `${n}/${scopedSessions.length} buổi`]);
    } else if (metric === "elo_gain") {
      rows = (data.members as { id: string }[]).flatMap(({ id }) => {
        const start = range.from ? eloAt(elo, id, range.from, true) : undefined;
        const end = eloAt(elo, id, range.to ?? "9999-12-31");
        const first = elo.find((p) => inRange(p.date) && typeof p.r?.[id] === "number")?.r[id];
        const base = start ?? first;
        return typeof end === "number" && typeof base === "number" && people.has(id) ? [[id, end - base, `${signed(Math.round(end - base))} ELO`] as [string, number, string]] : [];
      });
    } else {
      rows = [...people.entries()].filter(([, t]) => metric !== "win_rate" || t.m >= 3).map(([id, t]) => {
        const value = metric === "win_rate" ? t.w / t.m : metric === "matches" ? t.m : metric === "point_diff" ? t.pf - t.pa : t.w;
        return [id, value, describe(t)];
      });
    }
    // Ties go to the better point difference, then the name.
    const diff = (id: string) => { const t = people.get(id); return t ? t.pf - t.pa : 0; };
    rows.sort((x, y) => y[1] - x[1] || diff(y[0]) - diff(x[0]) || nameOf(x[0]).localeCompare(nameOf(y[0]), "vi"));
    const title = { wins: "thắng nhiều nhất", win_rate: "tỉ lệ thắng cao nhất (tối thiểu 3 trận)", matches: "đánh nhiều trận nhất", point_diff: "hiệu số cao nhất", attendance: "đi đều nhất", elo_gain: "tăng ELO nhiều nhất" }[metric] ?? metric;
    return `Top ${title} (${label}): ${rows.slice(0, limit).map(([id, , text], i) => `${i + 1}. ${nameOf(id)}: ${text}`).join("; ") || "chưa có dữ liệu"}.`;
  }

  if (lookup.tool === "session") {
    const session = isDate(lookup.date) ? sessions.find((s) => s.date === lookup.date) : sessions.at(-1);
    if (!session) return `Không có buổi đấu nào đã lưu ngày ${isDate(lookup.date) ? vnDate(lookup.date) : "đó"}.`;
    const list = matches.filter((m) => m.date === session.date);
    return `Buổi ${vnDate(session.date)}: có mặt ${session.present.length} người (${session.present.map(nameOf).join(", ")}). ${list.length} trận: ${list.map(fmt).join("; ")}.`;
  }
  return null;
}

/** The exact figures a question needs, as text for the answer's context, or "" when none are needed or the AI is busy. */
export async function clubLookups(data: Payload, turns: ChatTurn[], asker: string, today: string) {
  const members = (data.members as { name: string; active: boolean }[]).filter((m) => m.active).map((m) => m.name);
  const conversation = turns.slice(-5).map((turn) => `${turn.role === "user" ? "Thành viên" : "Trợ lý"}: ${turn.content.slice(0, 400).replace(/\s+/g, " ")}`).join("\n");
  let output: string;
  try {
    ({ text: output } = await chatWithAI(PLANNER, [{ role: "user", content: `HÔM NAY: ${today}\nNGƯỜI HỎI: ${asker}\nDANH SÁCH THÀNH VIÊN: ${members.join(", ")}\n\nHỘI THOẠI:\n${conversation}` }], { timeoutMs: 7000 }));
  } catch {
    return "";
  }
  let lookups: Lookup[];
  try {
    const parsed = JSON.parse(output.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
    lookups = Array.isArray(parsed.lookups) ? parsed.lookups.filter((x: unknown) => x && typeof x === "object").slice(0, 4) : [];
  } catch {
    return "";
  }
  const find = memberFinder(data);
  const names = new Map((data.members as { id: string; name: string }[]).map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(id) ?? "?";
  return lookups.map((lookup) => {
    try {
      return runClubLookup(lookup, data, nameOf, find, asker);
    } catch {
      return null;
    }
  }).filter(Boolean).join("\n");
}

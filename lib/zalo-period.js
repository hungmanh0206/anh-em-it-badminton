// Calendar periods stay local and are resolved against the club's timezone.
/** @typedef {{ unit: "month" | "week" | "day", offset?: number, month?: number, day?: number, year?: number } | { unit: "ambiguous" }} ZaloPeriod */

export function extractZaloPeriod(words) {
  const pattern = /\b(?:thang (\d{1,2})(?:\s*(?:[/.-]|nam)\s*(\d{4}))?|ngay (\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?|(thang|tuan) (nay|truoc|sau)|(hom qua|hom nay|ngay mai))\b/g;
  const matches = [...words.matchAll(pattern)];
  /** @type {ZaloPeriod | undefined} */
  let period;
  if (matches.length > 1) period = { unit: "ambiguous" };
  else if (matches.length === 1) {
    const [, month, monthYear, day, dateMonth, dateYear, unit, relative, dayWord] = matches[0];
    if (month) period = { unit: "month", month: Number(month), year: monthYear ? Number(monthYear) : undefined };
    else if (day) period = { unit: "day", day: Number(day), month: Number(dateMonth), year: dateYear ? Number(dateYear) : undefined };
    else if (unit) period = { unit: unit === "thang" ? "month" : "week", offset: relative === "truoc" ? -1 : relative === "sau" ? 1 : 0 };
    else period = { unit: "day", offset: dayWord === "hom qua" ? -1 : dayWord === "ngay mai" ? 1 : 0 };
  }
  const remaining = words.replace(pattern, " ").replace(/\s+/g, " ").trim().replace(/^(?:cua|vao|trong) | (?:cua|vao|trong)$/g, "");
  // Dates that could not be parsed are not a request for the default period.
  if (/\b(?:thang|ngay|tuan|nam) \d|\b(?:nam ngoai|nam sau|mua truoc)\b/.test(remaining)) period = { unit: "ambiguous" };
  if (period?.unit !== "ambiguous" && period?.month != null && (period.month < 1 || period.month > 12)) period = { unit: "ambiguous" };
  if (period?.unit !== "ambiguous" && period?.year != null && period.year < 1000) period = { unit: "ambiguous" };
  return { words: remaining, period };
}

/** @param {ZaloPeriod | undefined} period */
export function zaloMonthKey(period, todayKey) {
  if (period?.unit === "day" && period.offset === 0) return `${todayKey.slice(0, 7)}-01`;
  if (period && period.unit !== "month") return null;
  const [year, month] = todayKey.split("-").map(Number);
  if (period?.month != null && (period.month < 1 || period.month > 12)) return null;
  const resolved = new Date(Date.UTC(period?.year ?? year, (period?.month ?? month) - 1 + (period?.offset ?? 0), 1));
  return resolved.toISOString().slice(0, 10);
}

/** @param {ZaloPeriod | undefined} period */
export function zaloDayKey(period, todayKey) {
  if (period?.unit !== "day") return null;
  const [year, month, day] = todayKey.split("-").map(Number);
  const resolved = new Date(Date.UTC(period.year ?? year, (period.month ?? month) - 1, (period.day ?? day) + (period.offset ?? 0)));
  if (period.day != null && (resolved.getUTCDate() !== period.day || resolved.getUTCMonth() !== (period.month ?? month) - 1)) return null;
  return resolved.toISOString().slice(0, 10);
}

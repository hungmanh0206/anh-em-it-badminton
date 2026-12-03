// Vietnamese lunar calendar (âm lịch), by Hồ Ngọc Đức's astronomical algorithm in UTC+7, the time zone the
// Vietnamese calendar is set in (it differs from the Chinese one in some years).
const TIME_ZONE = 7;
const INT = Math.floor;
const DR = Math.PI / 180;

const julianDay = (day: number, month: number, year: number) => {
  const a = INT((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const jd = day + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
  return jd < 2299161 ? day + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083 : jd;
};

// The k-th new moon after 1900-01-01, as a fractional Julian day.
const newMoon = (k: number) => {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  let jd = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * DR);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let c = (0.1734 - 0.000393 * T) * Math.sin(M * DR) + 0.0021 * Math.sin(2 * DR * M);
  c = c - 0.4068 * Math.sin(Mpr * DR) + 0.0161 * Math.sin(DR * 2 * Mpr);
  c = c - 0.0004 * Math.sin(DR * 3 * Mpr);
  c = c + 0.0104 * Math.sin(DR * 2 * F) - 0.0051 * Math.sin(DR * (M + Mpr));
  c = c - 0.0074 * Math.sin(DR * (M - Mpr)) + 0.0004 * Math.sin(DR * (2 * F + M));
  c = c - 0.0004 * Math.sin(DR * (2 * F - M)) - 0.0006 * Math.sin(DR * (2 * F + Mpr));
  c = c + 0.001 * Math.sin(DR * (2 * F - Mpr)) + 0.0005 * Math.sin(DR * (2 * Mpr + M));
  const deltaT = T < -11
    ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
    : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return jd + c - deltaT;
};

const newMoonDay = (k: number) => INT(newMoon(k) + 0.5 + TIME_ZONE / 24);

// The sun's longitude at the start of a local day, in sixths of a half-turn (0–11: which 30° sector it is in).
const sunSector = (dayNumber: number) => {
  const T = (dayNumber - 0.5 - TIME_ZONE / 24 - 2451545.0) / 36525;
  const T2 = T * T;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let dl = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(DR * M);
  dl += (0.019993 - 0.000101 * T) * Math.sin(DR * 2 * M) + 0.00029 * Math.sin(DR * 3 * M);
  let longitude = (L0 + dl) * DR;
  longitude -= Math.PI * 2 * INT(longitude / (Math.PI * 2));
  return INT((longitude / Math.PI) * 6);
};

// The first day of the 11th lunar month (the one holding the winter solstice) of a year.
const lunarMonth11 = (year: number) => {
  const k = INT((julianDay(31, 12, year) - 2415021) / 29.530588853);
  const day = newMoonDay(k);
  return sunSector(day) >= 9 ? newMoonDay(k - 1) : day;
};

const leapMonthOffset = (a11: number) => {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let i = 1;
  let arc = sunSector(newMoonDay(k + i));
  let last;
  do {
    last = arc;
    i += 1;
    arc = sunSector(newMoonDay(k + i));
  } while (arc !== last && i < 14);
  return i - 1;
};

export type LunarDate = { day: number; month: number; year: number; leap: boolean };

export const solarToLunar = (date: Date): LunarDate => {
  const dayNumber = julianDay(date.getDate(), date.getMonth() + 1, date.getFullYear());
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = newMoonDay(k + 1);
  if (monthStart > dayNumber) monthStart = newMoonDay(k);
  let a11 = lunarMonth11(date.getFullYear());
  let b11 = a11;
  let year;
  if (a11 >= monthStart) {
    year = date.getFullYear();
    a11 = lunarMonth11(year - 1);
  } else {
    year = date.getFullYear() + 1;
    b11 = lunarMonth11(year);
  }
  const day = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let leap = false;
  let month = diff + 11;
  if (b11 - a11 > 365) {
    const leapDiff = leapMonthOffset(a11);
    if (diff >= leapDiff) {
      month = diff + 10;
      leap = diff === leapDiff;
    }
  }
  if (month > 12) month -= 12;
  if (month >= 11 && diff < 4) year -= 1;
  return { day, month, year, leap };
};

const CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"];
const CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];

/** "Bính Ngọ" for 2026. */
export const lunarYearName = (year: number) => `${CAN[(year + 6) % 10]} ${CHI[(year + 8) % 12]}`;

/** "10" or "10 nhuận". */
export const lunarMonthLabel = (lunar: LunarDate) => `${lunar.month}${lunar.leap ? " nhuận" : ""}`;

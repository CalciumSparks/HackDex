/** Date helpers shared by adapters and UI. All stored timestamps are UTC ISO strings. */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  // Chinese month names like "1月"
};

export function monthNumber(name: string): number | null {
  return MONTHS[name.toLowerCase().replace(/\.$/, "")] ?? null;
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Normalise a date input ("2027-01-04" or full ISO) to a Date; null when invalid. */
export function parseDate(v: string | number | null | undefined): Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIso(v: string | number | Date | null | undefined): string | null {
  const d = v instanceof Date ? v : parseDate(v as string | number);
  return d ? d.toISOString() : null;
}

/** Normalise a date to YYYY-MM-DD (UTC). */
export function toDateOnly(v: string | number | Date | null | undefined): string | null {
  const d = v instanceof Date ? v : parseDate(v as string | number);
  return d ? d.toISOString().slice(0, 10) : null;
}

/**
 * Devpost `submission_period_dates` looks like:
 *   "Oct 27 - Dec 22, 2026"
 *   "Nov 11, 2026 - Jan 11, 2027"
 *   "Dec 20 - 27, 2026"
 *   "Dec 31, 2026"
 * Returns { start: "YYYY-MM-DD", end: "YYYY-MM-DD" }.
 */
export function parseDevpostPeriod(s: string | null | undefined): { start: string; end: string } | null {
  if (!s) return null;
  const text = s.replace(/\s+/g, " ").trim();

  // Single date: "Dec 31, 2026"
  let m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    const d = isoFromYmd(+m[3], mo, +m[2]);
    return { start: d, end: d };
  }

  // "Mon D, YYYY - Mon D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\s*[-–—]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const m1 = monthNumber(m[1]);
    const m2 = monthNumber(m[4]);
    if (!m1 || !m2) return null;
    return { start: isoFromYmd(+m[3], m1, +m[2]), end: isoFromYmd(+m[6], m2, +m[5]) };
  }

  // "Mon D - Mon D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\s*[-–—]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const m1 = monthNumber(m[1]);
    const m2 = monthNumber(m[3]);
    if (!m1 || !m2) return null;
    return { start: isoFromYmd(+m[5], m1, +m[2]), end: isoFromYmd(+m[5], m2, +m[4]) };
  }

  // "Mon D - D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\s*[-–—]\s*(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    return { start: isoFromYmd(+m[4], mo, +m[2]), end: isoFromYmd(+m[4], mo, +m[3]) };
  }
  // "Mon D - Mon D, YYYY" handled above; "Mon D, YYYY - D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\s*[-–—]\s*(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    return { start: isoFromYmd(+m[3], mo, +m[2]), end: isoFromYmd(+m[5], mo, +m[4]) };
  }
  return null;
}

function isoFromYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * MLH markdown dates: "Jan 8 – 9, 2027", "Jan 29 – 31, 2027", "Dec 31, 2026 – Jan 2, 2027".
 */
export function parseMlhRange(s: string | null | undefined): { start: string; end: string } | null {
  if (!s) return null;
  const text = s.replace(/\s+/g, " ").trim();
  // single day
  let m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    const d = isoFromYmd(+m[3], mo, +m[2]);
    return { start: d, end: d };
  }
  // "Mon D – D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\s*[-–—]\s*(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    return { start: isoFromYmd(+m[4], mo, +m[2]), end: isoFromYmd(+m[4], mo, +m[3]) };
  }
  // "Mon D, YYYY – Mon D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})\s*[-–—]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const m1 = monthNumber(m[1]);
    const m2 = monthNumber(m[4]);
    if (!m1 || !m2) return null;
    return { start: isoFromYmd(+m[3], m1, +m[2]), end: isoFromYmd(+m[6], m2, +m[5]) };
  }
  // "Mon D – Mon D, YYYY"
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})\s*[-–—]\s*([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const m1 = monthNumber(m[1]);
    const m2 = monthNumber(m[3]);
    if (!m1 || !m2) return null;
    return { start: isoFromYmd(+m[5], m1, +m[2]), end: isoFromYmd(+m[5], m2, +m[4]) };
  }
  return null;
}

/** Format an ISO timestamp for Chinese UI: "12月22日 16:00" (Beijing time) or date-only. */
export function formatBeijing(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")}月${get("day")}日${withTime ? ` ${get("hour")}:${get("minute")}` : ""}`;
}

/** Full date like "2027年1月22日" */
export function formatDateZh(dateYmd: string | null | undefined): string {
  if (!dateYmd) return "";
  const m = dateYmd.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateYmd;
  return `${+m[1]}年${+m[2]}月${+m[3]}日`;
}

export function formatDateRangeZh(start: string | null | undefined, end: string | null | undefined): string {
  if (!start && !end) return "时间待定";
  if (start && !end) return formatDateZh(start);
  if (!start && end) return formatDateZh(end);
  const s = start!.slice(0, 10);
  const e = end!.slice(0, 10);
  if (s === e) return formatDateZh(s);
  if (s.slice(0, 4) === e.slice(0, 4) && s.slice(5, 7) === e.slice(5, 7)) {
    return `${formatDateZh(s)} – ${+e.slice(8, 10)}日`;
  }
  if (s.slice(0, 4) === e.slice(0, 4)) {
    return `${formatDateZh(s)} – ${+e.slice(5, 7)}月${+e.slice(8, 10)}日`;
  }
  return `${formatDateZh(s)} – ${formatDateZh(e)}`;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function daysUntil(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - now.getTime()) / 86_400_000);
}

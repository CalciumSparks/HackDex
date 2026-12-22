import type { DatabaseSync } from "node:sqlite";
import { formatBeijing } from "./dates";
import { formatCny } from "./money";
import { MODE_LABELS, type Mode } from "./taxonomy";

/**
 * Event change tracking.
 *
 * When the ingest pipeline re-merges an event from its source records, the merged fields
 * can differ from what was stored before (a deadline moved, the title was corrected, a
 * prize was added…). `recordChanges` diffs the meaningful fields and appends one row per
 * changed field to `event_changes`, so the event page and the change RSS feed can tell
 * users what moved since the last check.
 */

/** Fields that are worth telling users about. Everything else (scores, provenance, counters) is ignored. */
export const CHANGE_FIELDS = [
  "title",
  "start_date",
  "end_date",
  "reg_deadline",
  "mode",
  "city",
  "prize_cny",
  "prize_raw",
  "official_url",
  "organizer",
  "cost",
  "fee_amount",
] as const;

export type ChangeField = (typeof CHANGE_FIELDS)[number];

const DATE_FIELDS = new Set<string>(["start_date", "end_date", "reg_deadline"]);
const MAX_VALUE_LEN = 300;

export const CHANGE_FIELD_LABELS: Record<string, string> = {
  title: "标题",
  start_date: "开始日期",
  end_date: "结束日期",
  reg_deadline: "截止时间",
  mode: "参与形式",
  city: "城市",
  prize_cny: "奖金",
  prize_raw: "奖金说明",
  official_url: "官方链接",
  organizer: "主办方",
  cost: "报名费用",
  fee_amount: "报名费金额",
};

/** Short category tag used in RSS item titles, e.g. "【截止变更】". */
export function changeTag(field: string): string {
  switch (field) {
    case "reg_deadline":
      return "截止变更";
    case "start_date":
    case "end_date":
      return "时间变更";
    case "title":
      return "标题变更";
    case "mode":
    case "city":
      return "地点变更";
    case "prize_cny":
    case "prize_raw":
      return "奖金变更";
    case "official_url":
      return "链接变更";
    case "organizer":
      return "主办方变更";
    case "cost":
    case "fee_amount":
      return "费用变更";
    default:
      return "信息变更";
  }
}

export interface EventChangeRow {
  id: number;
  event_id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

export interface RecentChange extends EventChangeRow {
  slug: string;
  event_title: string;
}

/** Normalise a raw field value to a comparable string; null / undefined / "" all collapse to null. */
function normValue(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "boolean") return v ? "1" : "0";
  const s = String(v).trim();
  return s === "" ? null : s;
}

function truncate(s: string | null, max = MAX_VALUE_LEN): string | null {
  if (s === null) return null;
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Diff `before` (the existing events row) against `after` (the newly merged fields) and append
 * one `event_changes` row per meaningful field that changed. Pure `updated_at`-style churn is
 * ignored because only CHANGE_FIELDS are compared. Returns the number of change rows written.
 *
 * Callers must NOT invoke this for first-time inserts (there is no "before" to compare).
 */
export function recordChanges(db: DatabaseSync, eventId: number, before: object, after: object, now: string): number {
  const oldRow = before as Record<string, unknown>;
  const newRow = after as Record<string, unknown>;
  const insert = db.prepare("INSERT INTO event_changes (event_id, field, old_value, new_value, created_at) VALUES (?,?,?,?,?)");
  let count = 0;
  for (const field of CHANGE_FIELDS) {
    const a = normValue(oldRow[field]);
    const b = normValue(newRow[field]);
    if (a === b) continue;
    insert.run(eventId, field, truncate(a), truncate(b), now);
    count++;
  }
  return count;
}

/** Most recent changes for one event (newest first). */
export function changesForEvent(db: DatabaseSync, eventId: number, limit = 20): EventChangeRow[] {
  const lim = Math.max(1, Math.min(200, Math.floor(limit)));
  return db
    .prepare("SELECT id, event_id, field, old_value, new_value, created_at FROM event_changes WHERE event_id = ? ORDER BY created_at DESC, id DESC LIMIT ?")
    .all(eventId, lim) as unknown as EventChangeRow[];
}

/** Most recent changes across all events (newest first), with the event slug/title joined in. */
export function recentChanges(db: DatabaseSync, limit = 50, sinceDays: number | null = 30): RecentChange[] {
  const lim = Math.max(1, Math.min(500, Math.floor(limit)));
  const base = `SELECT c.id, c.event_id, c.field, c.old_value, c.new_value, c.created_at, e.slug AS slug, e.title AS event_title
    FROM event_changes c JOIN events e ON e.id = c.event_id`;
  if (sinceDays !== null) {
    const cutoff = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
    return db.prepare(`${base} WHERE c.created_at >= ? ORDER BY c.created_at DESC, c.id DESC LIMIT ?`).all(cutoff, lim) as unknown as RecentChange[];
  }
  return db.prepare(`${base} ORDER BY c.created_at DESC, c.id DESC LIMIT ?`).all(lim) as unknown as RecentChange[];
}

function shortText(v: string, max: number): string {
  const s = v.replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** YYYY-MM-DD in Beijing time (falls back to raw UTC slice when unparsable). */
function beijingYmd(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Date-only -> "1月5日"; datetime at 00:00 / 23:59 UTC (date-style deadlines) -> date only; otherwise "1月5日 23:59". */
function shortDate(v: string): string {
  const t = Date.parse(v);
  if (Number.isNaN(t)) return shortText(v, 24);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) || /T(00:00:00|23:59:59)(\.000)?Z?$/.test(v)) return formatBeijing(v);
  return formatBeijing(new Date(t).toISOString(), true);
}

/** Exact value for RSS titles: dates become Beijing YYYY-MM-DD (date-only strings kept as-is). */
function rawValue(field: string, v: string | null): string {
  if (v === null || v === "") return "未注明";
  if (DATE_FIELDS.has(field)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return beijingYmd(new Date(t).toISOString());
  }
  return shortText(v, 80);
}

/** Human-readable value for a changed field (used on the event detail page). */
export function formatChangeValue(field: string, value: string | null): string {
  if (value === null || value === "") return "未注明";
  if (DATE_FIELDS.has(field)) return shortDate(value);
  if (field === "mode") return MODE_LABELS[value as Mode]?.zh ?? value;
  if (field === "cost") return value === "free" ? "免费" : value === "paid" ? "需报名费" : "未注明";
  if (field === "prize_cny" || field === "fee_amount") {
    const n = Number(value);
    return Number.isFinite(n) ? `¥${formatCny(n)}` : shortText(value, 24);
  }
  return shortText(value, 60);
}

/** "12月31日 → 1月5日" style summary for a change row. */
export function changeSummary(c: Pick<EventChangeRow, "field" | "old_value" | "new_value">): string {
  return `${formatChangeValue(c.field, c.old_value)} → ${formatChangeValue(c.field, c.new_value)}`;
}

/** "old → new" values for RSS titles, e.g. "2026-12-31 → 2027-01-05" (dates normalised to Beijing YYYY-MM-DD). */
export function changeRawSummary(c: Pick<EventChangeRow, "field" | "old_value" | "new_value">): string {
  return `${rawValue(c.field, c.old_value)} → ${rawValue(c.field, c.new_value)}`;
}

/** Chinese label for a changed field. */
export function changeFieldLabel(field: string): string {
  return CHANGE_FIELD_LABELS[field] ?? field;
}

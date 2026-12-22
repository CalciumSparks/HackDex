import type { Status } from "./taxonomy";

export interface StatusInput {
  start_at?: string | null;
  end_at?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  reg_deadline?: string | null;
  reg_start_at?: string | null;
}

export interface StatusResult {
  status: Status;
  /** Days until registration closes (or the event starts when no deadline is known). Negative if already passed. */
  daysLeft: number | null;
  /** The timestamp `daysLeft` is measured against. */
  deadlineAt: string | null;
}

const DAY_MS = 86_400_000;

function ts(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

function daysBetween(from: number, to: number): number {
  return Math.ceil((to - from) / DAY_MS);
}

function dateStart(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

function dateEnd(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = Date.parse(`${d}T23:59:59Z`);
  return Number.isNaN(t) ? null : t;
}

/**
 * Derive the live status of an event. Pure function of timestamps + `now`,
 * so the index is never stale even if the pipeline hasn't run for a while.
 */
export function computeStatus(e: StatusInput, now: Date = new Date()): StatusResult {
  const nowT = now.getTime();
  const start = ts(e.start_at) ?? dateStart(e.start_date);
  const end = ts(e.end_at) ?? dateEnd(e.end_date);
  // A date-only deadline was stored as 23:59:59Z; that's close enough for status.
  const reg = ts(e.reg_deadline);
  const regStart = ts(e.reg_start_at);

  // Already finished
  if (end !== null && nowT > end) {
    return { status: "ended", daysLeft: reg !== null ? Math.floor((reg - nowT) / DAY_MS) : null, deadlineAt: e.reg_deadline ?? null };
  }
  if (end === null && start !== null && nowT > start + DAY_MS) {
    return { status: "ended", daysLeft: null, deadlineAt: null };
  }
  // In progress
  if (start !== null && nowT >= start) {
    return { status: "ongoing", daysLeft: null, deadlineAt: null };
  }

  // Registration deadline is the primary signal for "can I still join?"
  if (reg !== null) {
    const d = daysBetween(nowT, reg);
    if (d < 0) return { status: "closed", daysLeft: d, deadlineAt: e.reg_deadline! };
    if (d <= 3) return { status: "closing_soon", daysLeft: d, deadlineAt: e.reg_deadline! };
    if (regStart !== null && nowT < regStart) return { status: "upcoming", daysLeft: d, deadlineAt: e.reg_deadline! };
    return { status: "open", daysLeft: d, deadlineAt: e.reg_deadline! };
  }

  // No explicit registration deadline: fall back to the start date.
  if (start !== null) {
    const d = daysBetween(nowT, start);
    if (d < 0) return { status: "unknown", daysLeft: null, deadlineAt: null };
    if (d <= 3) return { status: "closing_soon", daysLeft: d, deadlineAt: e.start_at! };
    return { status: "open", daysLeft: d, deadlineAt: e.start_at! };
  }
  return { status: "unknown", daysLeft: null, deadlineAt: null };
}

/** Is the event still actionable (registration possible or happening right now)? */
export function isLiveStatus(s: Status): boolean {
  return s === "open" || s === "closing_soon" || s === "upcoming" || s === "ongoing";
}

/** Whether this event should be in the default "live" index view. */
export function isDefaultVisible(e: StatusInput & { status: Status }, now: Date = new Date()): boolean {
  if (e.status === "ended") return false;
  return isLiveStatus(e.status);
}

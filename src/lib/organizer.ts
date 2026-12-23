import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";
import { recordChanges, CHANGE_FIELDS } from "./changes";
import { refreshEvent, indexEventFts } from "./ingest/pipeline";
import { parseFeeInput } from "./ingest/fee";
import { toCny } from "./money";
import { parseDate, toIso, toDateOnly } from "./dates";
import { classifyCategories, type Mode } from "./taxonomy";
import { computeQuality } from "./dedupe";
import type { EventRow } from "./types";

/**
 * Organizer self-service: after an organizer claim is approved, the reviewer mints a
 * one-time edit token (only its sha256 hash is stored). The organizer can then edit
 * curated fields of their event at `/organizer/[token]` without waiting for a human.
 *
 * Safety rules:
 *  - token is shown once (on approval) and expires after TOKEN_TTL_DAYS
 *  - every edit is diffed into `event_changes` with old → new values (visible on the event page)
 *  - edits set `manual_override = 1` so the ingest pipeline keeps them instead of overwriting
 *  - admin can revoke tokens
 */

export const TOKEN_TTL_DAYS = 180;

/** Fields an organizer may edit, in display order.`fee` is handled specially (parsed → structured columns). */
export const ORGANIZER_FIELDS = [
  "title",
  "organizer",
  "start_date",
  "end_date",
  "reg_deadline",
  "mode",
  "city",
  "prize_raw",
  "official_url",
  "apply_url",
  "eligibility_raw",
  "team_raw",
  "fee",
] as const;
export type OrganizerField = (typeof ORGANIZER_FIELDS)[number];

export const ORGANIZER_FIELD_LABELS: Record<OrganizerField, string> = {
  title: "赛事名称",
  organizer: "主办方",
  start_date: "开始日期",
  end_date: "结束日期",
  reg_deadline: "报名截止日期",
  mode: "参与形式",
  city: "城市",
  prize_raw: "奖金说明",
  official_url: "官方链接",
  apply_url: "报名链接",
  eligibility_raw: "参赛资格说明",
  team_raw: "队伍规模",
  fee: "报名费用",
};

export const ORGANIZER_FIELD_HINTS: Record<OrganizerField, string> = {
  title: "与官方页面一致的完整名称",
  organizer: "主办方全称",
  start_date: "YYYY-MM-DD（活动第一天）",
  end_date: "YYYY-MM-DD（活动最后一天）",
  reg_deadline: "YYYY-MM-DD（报名截止当天 23:59 北京时间）",
  mode: "online / offline / hybrid",
  city: "中文通名，例如 上海、北京、清迈；线上活动可留空",
  prize_raw: "原文即可，例如「总奖池 10 万元」",
  official_url: "https://… 官方页面",
  apply_url: "https://… 报名表 / 报名平台",
  eligibility_raw: "面向谁、身份 / 年龄 / 地区限制",
  team_raw: "例如「每队 1–4 人」",
  fee: "填「免费」或具体金额，例如「¥50/人」「S$68」",
};

export interface OrganizerTokenRow {
  id: number;
  event_id: number;
  claim_id: number | null;
  token_hash: string;
  token_prefix: string;
  organizer_name: string;
  contact_email: string | null;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface OrganizerTokenView {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  organizer_name: string;
  contact_email: string | null;
  token_prefix: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  active: boolean;
}

export function hashOrganizerToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function isOrganizerTokenFormat(raw: string | null | undefined): raw is string {
  return !!raw && /^hd_org_[A-Za-z0-9_-]{16,80}$/.test(raw);
}

function expiryFrom(now: Date): string {
  return new Date(now.getTime() + TOKEN_TTL_DAYS * 86_400_000).toISOString();
}

/** Mint a fresh edit token for an event (called when a claim is approved). Returns the raw token once. */
export function mintOrganizerToken(
  db: DatabaseSync,
  input: { eventId: number; claimId?: number | null; organizerName: string; contactEmail?: string | null },
  now: Date = new Date(),
): { token: string; id: number; expiresAt: string } {
  const raw = `hd_org_${crypto.randomBytes(24).toString("base64url")}`;
  const hash = hashOrganizerToken(raw);
  const prefix = raw.slice(0, 14);
  const expiresAt = expiryFrom(now);
  const res = db
    .prepare(
      `INSERT INTO organizer_tokens (event_id, claim_id, token_hash, token_prefix, organizer_name, contact_email, created_at, expires_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    )
    .run(input.eventId, input.claimId ?? null, hash, prefix, input.organizerName.slice(0, 120), input.contactEmail ? input.contactEmail.slice(0, 160) : null, now.toISOString(), expiresAt);
  return { token: raw, id: Number(res.lastInsertRowid), expiresAt };
}

export function verifyOrganizerToken(db: DatabaseSync, raw: string): { row: OrganizerTokenRow; eventId: number } | null {
  if (!isOrganizerTokenFormat(raw)) return null;
  const hash = hashOrganizerToken(raw);
  const row = db.prepare("SELECT * FROM organizer_tokens WHERE token_hash = ?").get(hash) as OrganizerTokenRow | undefined;
  if (!row) return null;
  if (row.revoked_at) return null;
  if (Date.parse(row.expires_at) < Date.now()) return null;
  db.prepare("UPDATE organizer_tokens SET last_used_at = ? WHERE id = ?").run(nowIso(), row.id);
  return { row, eventId: row.event_id };
}

/** For the admin queue: tokens of one event (metadata only, never raw token). */
export function tokensForEvent(db: DatabaseSync, eventId: number): OrganizerTokenView[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.event_id, e.title AS event_title, e.slug AS event_slug, t.organizer_name, t.contact_email, t.token_prefix,
              t.created_at, t.expires_at, t.last_used_at, t.revoked_at
       FROM organizer_tokens t JOIN events e ON e.id = t.event_id WHERE t.event_id = ? ORDER BY t.id DESC`,
    )
    .all(eventId) as unknown as Omit<OrganizerTokenView, "active">[];
  const nowT = Date.now();
  return rows.map((r) => ({ ...r, active: !r.revoked_at && Date.parse(r.expires_at) > nowT }));
}

export function listOrganizerTokens(db: DatabaseSync, limit = 100): OrganizerTokenView[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.event_id, e.title AS event_title, e.slug AS event_slug, t.organizer_name, t.contact_email, t.token_prefix,
              t.created_at, t.expires_at, t.last_used_at, t.revoked_at
       FROM organizer_tokens t JOIN events e ON e.id = t.event_id ORDER BY t.id DESC LIMIT ?`,
    )
    .all(limit) as unknown as Omit<OrganizerTokenView, "active">[];
  const nowT = Date.now();
  return rows.map((r) => ({ ...r, active: !r.revoked_at && Date.parse(r.expires_at) > nowT }));
}

export function revokeOrganizerToken(db: DatabaseSync, id: number): boolean {
  const res = db.prepare("UPDATE organizer_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(nowIso(), id);
  return res.changes > 0;
}

export interface OrganizerEditResult {
  ok: boolean;
  applied: string[];
  errors: string[];
}

const DATE_FIELDS = new Set<string>(["start_date", "end_date", "reg_deadline"]);
const URL_FIELDS = new Set<string>(["official_url", "apply_url"]);
const MODES = new Set(["online", "offline", "hybrid", "unknown"]);

/**
 * Apply organizer edits to an event. Only whitelisted fields, each validated. Appends one
 * event_changes row per really-changed field, sets manual_override=1, rebuilds FTS.
 */
export function applyOrganizerEdit(
  db: DatabaseSync,
  eventId: number,
  patch: Record<string, unknown>,
  meta: { organizerName: string; sourceLabel?: string },
  now: Date = new Date(),
): OrganizerEditResult {
  const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as (EventRow & { manual_override: number; merged_into: number | null }) | undefined;
  if (!ev) return { ok: false, applied: [], errors: ["赛事不存在"] };
  if (ev.merged_into) return { ok: false, applied: [], errors: ["该赛事已合并到其它条目，无法编辑"] };
  if (!ev.is_active) return { ok: false, applied: [], errors: ["该赛事已失效，无法编辑"] };

  const applied: string[] = [];
  const errors: string[] = [];
  const updates: Record<string, unknown> = {};
  const changePairs: { field: string; before: string | null; after: string | null }[] = [];

  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const nowIsoStr = now.toISOString();

  for (const field of ORGANIZER_FIELDS) {
    if (!(field in patch)) continue;
    const raw = patch[field];
    if (raw === undefined) continue;

    if (field === "fee") {
      const feeText = str(raw).slice(0, 120);
      if (!feeText) continue;
      const parsed = parseFeeInput(feeText);
      const cost = parsed.cost;
      if (cost === "unknown") {
        errors.push("报名费用格式无法识别：请填「免费」或包含币种与金额，例如 ¥50 / S$68 / $25");
        continue;
      }
      const amount = parsed.amount;
      const currency = parsed.currency;
      const cny = parsed.cny ?? (amount != null && currency ? toCny(amount, currency) : null);
      const beforeCost = ev.cost;
      const beforeAmt = ev.fee_amount;
      if (beforeCost !== cost || (beforeAmt ?? null) !== (amount ?? null)) {
        updates.cost = cost;
        updates.fee_amount = amount;
        updates.fee_currency = currency;
        updates.fee_cny = cny;
        updates.fee_evidence = `主办方自述：${feeText}`;
        updates.fee_per_team = parsed.perTeam ? 1 : 0;
        updates.fee_raw = null;
        applied.push("fee");
        changePairs.push({ field: "cost", before: beforeCost === "unknown" ? null : beforeCost, after: cost });
        if ((beforeAmt ?? null) !== (amount ?? null)) changePairs.push({ field: "fee_amount", before: beforeAmt != null ? String(beforeAmt) : null, after: amount != null ? String(amount) : null });
      }
      continue;
    }

    if (field === "mode") {
      const m = str(raw).toLowerCase();
      if (!MODES.has(m)) {
        errors.push("参与形式应为 online / offline / hybrid");
        continue;
      }
      const before = ev.mode === "unknown" ? null : ev.mode;
      if (m !== (ev.mode ?? "unknown")) {
        updates.mode = m as Mode;
        applied.push("mode");
        changePairs.push({ field: "mode", before, after: m });
      }
      continue;
    }

    if (DATE_FIELDS.has(field)) {
      const v = str(raw);
      if (v === "") {
        // clearing a date is allowed for optional end_date only; required ones cannot be emptied
        if (field === "end_date" && ev.end_date) {
          updates.end_date = null;
          applied.push(field);
          changePairs.push({ field, before: ev.end_date, after: null });
        }
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !parseDate(v)) {
        errors.push(`${ORGANIZER_FIELD_LABELS[field]} 格式应为 YYYY-MM-DD`);
        continue;
      }
      // Validate range against the resulting start/end.
      const nextStart = (field === "start_date" ? v : ev.start_date) ?? null;
      const nextEnd = (field === "end_date" ? v : ev.end_date) ?? null;
      if (nextStart && nextEnd && nextEnd < nextStart) {
        errors.push("结束日期不能早于开始日期");
        continue;
      }
      if (field === "reg_deadline" && nextStart) {
        // A registration deadline after the event has ended is almost certainly a typo; allow same day only.
        if (v > nextStart) {
          errors.push("报名截止日期不应晚于活动开始日期（若确实如此，请通过纠错渠道说明）");
          continue;
        }
      }
      const before = (ev as unknown as Record<string, unknown>)[field] as string | null;
      if (v !== before) {
        updates[field] = field === "reg_deadline" ? `${v}T23:59:59Z` : v;
        if (field === "start_date") updates.start_at = null;
        if (field === "end_date") updates.end_at = null;
        updates.deadline_kind = field === "reg_deadline" ? "registration" : ev.deadline_kind;
        applied.push(field);
        changePairs.push({ field, before, after: v });
      }
      continue;
    }

    if (URL_FIELDS.has(field)) {
      const v = str(raw);
      if (!v) {
        if (field === "apply_url" && ev.apply_url) {
          updates[field] = null;
          applied.push(field);
          changePairs.push({ field, before: ev.apply_url, after: null });
        }
        continue;
      }
      try {
        const u = new URL(v);
        if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
      } catch {
        errors.push(`${ORGANIZER_FIELD_LABELS[field]} 必须是 http/https 链接`);
        continue;
      }
      const before = (ev as unknown as Record<string, unknown>)[field] as string | null;
      if (v !== before) {
        updates[field] = v.slice(0, 500);
        if (field === "official_url" || field === "apply_url") {
          updates.link_status = "unknown";
          updates.link_checked_at = null;
        }
        applied.push(field);
        if (field === "official_url") changePairs.push({ field, before, after: v.slice(0, 500) });
      }
      continue;
    }

    // Plain strings: title, organizer, city, prize_raw, eligibility_raw, team_raw
    const v = str(raw);
    const maxLen: Record<string, number> = { title: 180, organizer: 120, city: 60, prize_raw: 200, eligibility_raw: 500, team_raw: 120 };
    const clipped = v.slice(0, maxLen[field] ?? 200);
    if (field === "title" && clipped.length < 3) {
      errors.push("赛事名称至少 3 个字");
      continue;
    }
    const before = (ev as unknown as Record<string, unknown>)[field] as string | null;
    const after = clipped || null;
    if (after !== (before ?? null) && !(after === null && before === null)) {
      updates[field] = after;
      if (field === "city") {
        // a curated city invalidates the derived lat/lng so adapters/search can re-geocode
        updates.geo_confidence = after ? Math.max(ev.geo_confidence ?? 0, 0.9) : ev.geo_confidence;
      }
      applied.push(field);
      if ((CHANGE_FIELDS as readonly string[]).includes(field)) changePairs.push({ field, before: before ?? null, after });
    }
  }

  if (Object.keys(updates).length === 0) {
    return { ok: errors.length === 0, applied: [], errors };
  }

  // Record changes (old → new) so the event page's "最近变动" and the changes RSS tell the story.
  const beforeRow = { ...ev };
  const afterRow = { ...ev, ...updates };
  const changedFields = changePairs.filter((p) => (p.before ?? null) !== (p.after ?? null));
  for (const p of changedFields) {
    db.prepare("INSERT INTO event_changes (event_id, field, old_value, new_value, created_at) VALUES (?,?,?,?,?)").run(
      eventId,
      p.field,
      p.before !== null ? String(p.before).slice(0, 300) : null,
      p.after !== null ? String(p.after).slice(0, 300) : null,
      nowIsoStr,
    );
  }
  void beforeRow;

  updates.manual_override = 1;
  updates.verified_by = meta.sourceLabel ?? `organizer:${meta.organizerName}`.slice(0, 60);
  updates.last_verified_at = nowIsoStr;
  updates.updated_at = nowIsoStr;

  const cols = Object.keys(updates);
  const sets = cols.map((c) => `${c} = ?`).join(", ");
  const vals = cols.map((c) => updates[c] as string | number | null);
  db.prepare(`UPDATE events SET ${sets} WHERE id = ?`).run(...vals, eventId);

  // Re-derive quality score and FTS index.
  const fresh = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as unknown as EventRow;
  const quality = computeQuality(fresh as unknown as Parameters<typeof computeQuality>[0]);
  db.prepare("UPDATE events SET quality_score = ? WHERE id = ?").run(quality, eventId);

  // If the title changed, categories may change too: reclassify and merge into the existing set.
  if (applied.includes("title")) {
    const cats = classifyCategories([fresh.title, fresh.summary ?? "", fresh.description ?? ""].join("\n"));
    const ins = db.prepare("INSERT OR IGNORE INTO event_categories (event_id, category) VALUES (?, ?)");
    for (const c of cats) ins.run(eventId, c);
  }
  indexEventFts(db, eventId);
  void afterRow;
  void refreshEvent;

  return { ok: errors.length === 0, applied, errors };
}

/** Human-readable hint list for the organizer edit page. */
export function organizerEditableSnapshot(ev: EventRow): Record<OrganizerField, string> {
  const feeStr = ev.cost === "free" ? "免费" : ev.cost === "paid" ? `${ev.fee_amount ?? ""}${ev.fee_currency ?? ""}`.trim() || "需报名费（请在下方补充金额）" : "";
  return {
    title: ev.title ?? "",
    organizer: ev.organizer ?? "",
    start_date: ev.start_date ?? "",
    end_date: ev.end_date ?? "",
    reg_deadline: ev.reg_deadline ? ev.reg_deadline.slice(0, 10) : "",
    mode: ev.mode ?? "unknown",
    city: ev.city ?? "",
    prize_raw: ev.prize_raw ?? "",
    official_url: ev.official_url ?? "",
    apply_url: ev.apply_url ?? "",
    eligibility_raw: ev.eligibility_raw ?? "",
    team_raw: ev.team_raw ?? "",
    fee: feeStr,
  };
}

void toIso;
void toDateOnly;

/**
 * Admin-side event curation: manual event creation, whitelisted field editing, feature/hide/restore,
 * and submission review (approve → create or attach to an existing event; reject).
 *
 * All edits set `manual_override = 1` (so the ingest pipeline keeps curated values), diff meaningful
 * fields into `event_changes`, refresh `quality_score`, and rebuild the FTS row.
 */
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { nowIso, transaction } from "./db";
import { CATEGORY_BY_SLUG, type EligibilityKey, type Mode } from "./taxonomy";
import type { DeadlineKind, EventRow } from "./types";
import { finalizeRecord, type RecordDraft, normalizeDeadline } from "./ingest/normalize";
import { mergeAttached } from "./ingest/merge";
import { insertEvent, indexEventFts, refreshEvent, writeCollections, hashOf } from "./ingest/pipeline";
import { recordChanges } from "./changes";
import { computeQuality } from "./dedupe";
import { parseFeeInput } from "./ingest/fee";
import { parsePrizeText, toCny } from "./money";
import { parseDate, toIso } from "./dates";
import { findCity, countryByCode } from "./geo";

export const MANUAL_SOURCE_ID = "manual";

/** Register the synthetic "manual" source if it is missing (idempotent). */
export function ensureManualSource(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO sources (id, name, kind, homepage, fetch_interval_minutes, trust_weight, robots_policy, adapter_config, enabled, created_at)
     VALUES (?,?,?,?,?,?,?,?,1,?)
     ON CONFLICT(id) DO NOTHING`,
  ).run(MANUAL_SOURCE_ID, "人工补录", "manual", "", 0, 1.0, "", "{}", nowIso());
}

// ---------------------------------------------------------------------------
// Input validation helpers
// ---------------------------------------------------------------------------

const MODES = new Set<string>(["online", "offline", "hybrid", "unknown"]);
const COSTS = new Set<string>(["free", "paid", "unknown"]);
const DEADLINE_KINDS = new Set<string>(["submission", "registration", "rolling", "unknown"]);
const CONTINENTS = new Set<string>(["asia", "europe", "north-america", "south-america", "africa", "oceania", "online"]);
const ELIGIBILITY_KEYS = new Set<string>(["students", "high_school", "professionals", "diversity", "open"]);
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Strict YYYY-MM-DD validation (rejects rollover like 2026-02-30). */
export function isValidDateOnly(v: string): boolean {
  if (!DATE_ONLY_RE.test(v)) return false;
  const d = parseDate(v);
  return !!d && d.toISOString().slice(0, 10) === v;
}

/** Normalise a URL to http/https; returns null when invalid. */
function validHttpUrl(v: string): string | null {
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function num(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

function bool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (v === 1 || v === 0) return v === 1;
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  return null;
}

function strList(v: unknown, maxItems: number, maxLen = 40): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,，\n]/) : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const s = typeof item === "string" ? item.trim().slice(0, maxLen) : "";
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function eligibilityList(v: unknown): EligibilityKey[] {
  return strList(v, 6, 24).filter((k): k is EligibilityKey => ELIGIBILITY_KEYS.has(k));
}

// ---------------------------------------------------------------------------
// Manual event creation
// ---------------------------------------------------------------------------

export interface ManualEventInput {
  title?: unknown;
  organizer?: unknown;
  official_url?: unknown;
  apply_url?: unknown;
  start_date?: unknown;
  end_date?: unknown;
  reg_deadline?: unknown;
  mode?: unknown;
  city?: unknown;
  prize_raw?: unknown;
  description?: unknown;
  summary?: unknown;
  category?: unknown;
  categories?: unknown;
  eligibility?: unknown;
  eligibility_raw?: unknown;
  tags?: unknown;
  fee_raw?: unknown;
  team_raw?: unknown;
  team_min?: unknown;
  team_max?: unknown;
  venue?: unknown;
  country_code?: unknown;
  cover_image?: unknown;
  featured?: unknown;
  curated_note?: unknown;
  /** Optional originating submission id (used for externalId + provenance). */
  submission_id?: unknown;
}

export interface ManualEventResult {
  ok: boolean;
  id?: number;
  slug?: string;
  errors: string[];
  warnings: string[];
}

/** Build a NormalizedRecord draft (via finalizeRecord) from admin-entered fields. */
export function draftFromInput(input: ManualEventInput, externalId: string, now: Date): { draft: RecordDraft; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const title = str(input.title, 180);
  if (title.length < 3) errors.push("赛事名称至少 3 个字");

  const start = str(input.start_date, 10);
  const end = str(input.end_date, 10);
  const deadline = str(input.reg_deadline, 10);
  if (start && !isValidDateOnly(start)) errors.push("开始日期格式应为 YYYY-MM-DD");
  if (end && !isValidDateOnly(end)) errors.push("结束日期格式应为 YYYY-MM-DD");
  if (deadline && !isValidDateOnly(deadline)) errors.push("报名截止日期格式应为 YYYY-MM-DD");
  if (isValidDateOnly(start) && isValidDateOnly(end) && end < start) errors.push("结束日期不能早于开始日期");
  if (isValidDateOnly(deadline) && isValidDateOnly(start) && deadline > start) errors.push("报名截止日期不应晚于活动开始日期");

  const officialRaw = str(input.official_url, 500);
  const applyRaw = str(input.apply_url, 500);
  const official = officialRaw ? validHttpUrl(officialRaw) : null;
  const apply = applyRaw ? validHttpUrl(applyRaw) : null;
  if (officialRaw && !official) errors.push("官方链接必须是 http/https 链接");
  if (applyRaw && !apply) errors.push("报名链接必须是 http/https 链接");
  if (!official && !apply) warnings.push("未填写官方链接或报名链接，赛事将只有人工补录来源");

  const coverRaw = str(input.cover_image, 500);
  const cover = coverRaw ? validHttpUrl(coverRaw) : null;
  if (coverRaw && !cover) errors.push("封面图必须是 http/https 链接");

  const modeRaw = str(input.mode, 12).toLowerCase();
  const modeValid = !modeRaw || MODES.has(modeRaw);
  if (!modeValid) errors.push("参与形式应为 online / offline / hybrid / unknown");
  const mode: Mode = MODES.has(modeRaw) ? (modeRaw as Mode) : "unknown";

  const cityRaw = str(input.city, 60);
  const cityHit = cityRaw ? findCity(cityRaw) : null;
  const countryCodeRaw = str(input.country_code, 2).toUpperCase();
  const countryInfo = countryCodeRaw ? countryByCode(countryCodeRaw) : cityHit ? countryByCode(cityHit.country) : null;
  if (countryCodeRaw && !countryInfo) errors.push("国家代码无效（ISO 3166-1 alpha-2，例如 CN / US / SG）");

  const prizeRaw = str(input.prize_raw, 200);
  const prize = prizeRaw ? parsePrizeText(prizeRaw) : null;

  const feeRaw = str(input.fee_raw, 120);
  const feeParsed = feeRaw ? parseFeeInput(feeRaw) : null;
  if (feeRaw && feeParsed && feeParsed.cost === "unknown") warnings.push("报名费用无法识别：请填「免费」或包含币种与金额，例如 ¥50 / S$68");
  const cost = feeParsed && feeParsed.cost !== "unknown" ? feeParsed.cost : undefined;
  const fee = feeParsed && feeParsed.cost !== "unknown" ? feeParsed : undefined;

  const eligibilityRaw = str(input.eligibility_raw, 500);
  const eligibility = eligibilityList(input.eligibility);

  const teamMin = num(input.team_min, 1, 50);
  const teamMax = num(input.team_max, 1, 50);
  if (teamMin !== null && teamMax !== null && teamMax < teamMin) errors.push("队伍人数上限不能小于下限");

  const draft: RecordDraft = {
    sourceId: MANUAL_SOURCE_ID,
    externalId,
    sourceUrl: official ?? apply ?? "",
    applyUrl: apply ?? official ?? null,
    title,
    summary: str(input.summary, 320) || null,
    description: str(input.description, 6000) || null,
    organizer: str(input.organizer, 120) || null,
    startDate: start || null,
    endDate: end || null,
    regDeadline: deadline || null,
    deadlineKind: (deadline ? "registration" : "unknown") as DeadlineKind,
    mode,
    cityZh: cityHit ? cityHit.zh : cityRaw || null,
    cityEn: cityHit ? cityHit.en : null,
    country: countryInfo?.en ?? null,
    countryCode: countryInfo?.code ?? null,
    continent: countryInfo?.continent ?? null,
    lat: cityHit?.lat ?? null,
    lng: cityHit?.lng ?? null,
    geoConfidence: cityHit ? 0.95 : 0,
    venue: str(input.venue, 160) || null,
    prizeRaw: prizeRaw || null,
    prizeAmount: prize?.amount ?? null,
    prizeCurrency: prize?.currency ?? null,
    prizeCny: prize?.cny ?? null,
    teamMin,
    teamMax,
    teamRaw: str(input.team_raw, 120) || null,
    eligibilityRaw: eligibilityRaw || null,
    eligibility,
    cost,
    feeRaw: feeRaw || null,
    fee,
    categories: strList(input.categories, 13, 24),
    tags: strList(input.tags, 24, 40),
    coverImage: cover,
  };
  return { draft, errors, warnings };
}

/**
 * Create a curated event that has no upstream source (e.g. an admin-created event or an approved
 * submission). Registered under the synthetic `manual` source with trust 1.0.
 */
export function createManualEvent(db: DatabaseSync, input: ManualEventInput, now: Date = new Date()): ManualEventResult {
  ensureManualSource(db);
  const ts = now.toISOString();
  const sid = input.submission_id !== undefined && input.submission_id !== null ? Number(input.submission_id) : null;
  const externalId = sid && Number.isInteger(sid) && sid > 0 ? `manual:submission:${sid}` : `manual:${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;

  const { draft, errors, warnings } = draftFromInput(input, externalId, now);
  const rawCategory = str(input.category, 24);
  if (rawCategory && !CATEGORY_BY_SLUG[rawCategory]) errors.push(`赛道 slug 无效：${rawCategory}`);
  if (errors.length > 0) return { ok: false, errors, warnings };

  const rec = finalizeRecord(draft, now);
  // Explicit admin categories / eligibility must survive finalizeRecord's heuristics.
  const explicitCats = [...strList(input.categories, 13, 24), ...strList(input.category, 13, 24)];
  if (explicitCats.length > 0) rec.categories = [...new Set(explicitCats)];
  const explicitEl = eligibilityList(input.eligibility);
  if (explicitEl.length > 0) rec.eligibility = explicitEl;

  const merged = mergeAttached([{ rec, trust: 1.0, sourceId: MANUAL_SOURCE_ID }]);
  let id = 0;
  let slug = "";
  transaction(db, () => {
    id = insertEvent(db, merged, rec.title, rec.externalId, ts);
    const rawHash = hashOf(JSON.stringify(rec));
    db.prepare(
      `INSERT INTO event_sources (event_id, source_id, external_id, source_url, apply_url, title, raw_hash, extracted_json, confidence, is_active, first_seen_at, last_seen_at, last_changed_at, verified_at)
       VALUES (?,?,?,?,?,?,?,?,1,1,?,?,?,?)`,
    ).run(id, MANUAL_SOURCE_ID, rec.externalId, rec.sourceUrl || rec.applyUrl || "", rec.applyUrl, rec.title, rawHash, JSON.stringify(rec), ts, ts, ts, ts);
    const featured = bool(input.featured) === true ? 1 : 0;
    const note = str(input.curated_note, 500) || null;
    // The merge layer derives official_url from applyUrl; keep the admin-entered URLs verbatim.
    db.prepare("UPDATE events SET manual_override = 1, featured = ?, curated_note = ?, official_url = COALESCE(?, official_url), apply_url = COALESCE(?, apply_url) WHERE id = ?").run(
      featured,
      note,
      str(input.official_url, 500) || null,
      str(input.apply_url, 500) || str(input.official_url, 500) || null,
      id,
    );
    const fresh = db.prepare("SELECT * FROM events WHERE id = ?").get(id) as unknown as EventRow;
    db.prepare("UPDATE events SET quality_score = ? WHERE id = ?").run(computeQuality(fresh as never), id);
    indexEventFts(db, id);
    slug = fresh.slug;
  });
  return { ok: true, id, slug, errors: [], warnings };
}

// ---------------------------------------------------------------------------
// Whitelisted field editing
// ---------------------------------------------------------------------------

export const ADMIN_EDITABLE_FIELDS = [
  "title",
  "summary",
  "description",
  "organizer",
  "mode",
  "city",
  "city_en",
  "country",
  "country_code",
  "continent",
  "venue",
  "lat",
  "lng",
  "start_date",
  "end_date",
  "start_at",
  "end_at",
  "reg_deadline",
  "deadline_kind",
  "official_url",
  "apply_url",
  "cover_image",
  "prize_raw",
  "prize_cny",
  "prize_currency",
  "prize_amount",
  "eligibility_raw",
  "team_min",
  "team_max",
  "team_raw",
  "fee_amount",
  "fee_currency",
  "fee_cny",
  "cost",
  "fee_raw",
  "categories",
  "eligibility",
  "tags",
  "featured",
  "curated_note",
  "is_active",
] as const;
export type AdminEditableField = (typeof ADMIN_EDITABLE_FIELDS)[number];

export interface UpdateEventResult {
  ok: boolean;
  applied: string[];
  errors: string[];
}

/**
 * Apply a validated admin patch to an event. Unknown keys are ignored. Each provided field is
 * validated; invalid values are reported in `errors` without blocking valid fields.
 */
export function updateEventFields(
  db: DatabaseSync,
  eventId: number,
  patch: Record<string, unknown>,
  actorLabel: string,
  now: Date = new Date(),
): UpdateEventResult {
  const ev = db
    .prepare("SELECT * FROM events WHERE id = ?")
    .get(eventId) as (EventRow & { manual_override: number; merged_into: number | null; featured?: number | null; curated_note?: string | null }) | undefined;
  if (!ev) return { ok: false, applied: [], errors: ["赛事不存在"] };
  if (ev.merged_into) return { ok: false, applied: [], errors: ["该赛事已合并到其它条目，无法编辑"] };

  const errors: string[] = [];
  const applied: string[] = [];
  const updates: Record<string, unknown> = {};
  const ts = now.toISOString();
  const norm = (v: unknown) => (v === undefined ? null : v);
  const upd = (field: string, value: unknown, before: unknown) => {
    const same = value === null && (before === null || before === undefined);
    if (same || isDeepStrictEqual(norm(value), norm(before))) return;
    updates[field] = value;
    applied.push(field);
  };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(patch, k) && patch[k] !== undefined;

  // --- Plain text fields ---
  if (has("title")) {
    const v = str(patch.title, 180);
    if (v.length < 3) errors.push("赛事名称至少 3 个字");
    else upd("title", v, ev.title);
  }
  if (has("summary")) upd("summary", str(patch.summary, 320) || null, ev.summary);
  if (has("description")) upd("description", str(patch.description, 6000) || null, ev.description);
  if (has("organizer")) upd("organizer", str(patch.organizer, 120) || null, ev.organizer);
  if (has("venue")) upd("venue", str(patch.venue, 160) || null, ev.venue);

  // --- Location ---
  if (has("city")) {
    const v = str(patch.city, 60);
    const hit = v ? findCity(v) : null;
    if (hit) {
      upd("city", hit.zh, ev.city);
      if (!has("city_en")) upd("city_en", hit.en, ev.city_en);
      if (!has("country_code")) {
        const c = countryByCode(hit.country);
        if (c) {
          if (!has("country")) upd("country", c.en, ev.country);
          upd("country_code", c.code, ev.country_code);
          if (!has("continent")) upd("continent", c.continent, ev.continent);
        }
      }
      upd("lat", hit.lat, ev.lat);
      upd("lng", hit.lng, ev.lng);
      updates.geo_confidence = 0.95;
    } else {
      upd("city", v || null, ev.city);
    }
  }
  if (has("city_en")) upd("city_en", str(patch.city_en, 80) || null, ev.city_en);
  if (has("country")) upd("country", str(patch.country, 80) || null, ev.country);
  if (has("country_code")) {
    const raw = str(patch.country_code, 2).toUpperCase();
    if (!raw) {
      upd("country_code", null, ev.country_code);
    } else {
      const c = countryByCode(raw);
      if (!c) errors.push("国家代码无效（ISO 3166-1 alpha-2，例如 CN / US / SG）");
      else {
        upd("country_code", c.code, ev.country_code);
        if (!has("country")) upd("country", c.en, ev.country);
        if (!has("continent")) upd("continent", c.continent, ev.continent);
      }
    }
  }
  if (has("continent")) {
    const v = str(patch.continent, 24).toLowerCase();
    if (!v) upd("continent", null, ev.continent);
    else if (!CONTINENTS.has(v)) errors.push("大洲取值无效");
    else upd("continent", v, ev.continent);
  }
  if (has("lat")) {
    const n = num(patch.lat, -90, 90);
    if (patch.lat !== "" && patch.lat !== null && n === null) errors.push("纬度需为 -90 到 90 的数字");
    else upd("lat", n, ev.lat);
  }
  if (has("lng")) {
    const n = num(patch.lng, -180, 180);
    if (patch.lng !== "" && patch.lng !== null && n === null) errors.push("经度需为 -180 到 180 的数字");
    else upd("lng", n, ev.lng);
  }

  // --- Mode ---
  if (has("mode")) {
    const m = str(patch.mode, 12).toLowerCase();
    if (!MODES.has(m)) errors.push("参与形式应为 online / offline / hybrid / unknown");
    else upd("mode", m as Mode, ev.mode);
  }

  // --- Dates ---
  if (has("start_date")) {
    const v = str(patch.start_date, 10);
    if (v === "") {
      upd("start_date", null, ev.start_date);
      upd("start_at", null, ev.start_at);
    } else if (!isValidDateOnly(v)) {
      errors.push("开始日期格式应为 YYYY-MM-DD");
    } else {
      upd("start_date", v, ev.start_date);
      upd("start_at", null, ev.start_at);
    }
  }
  if (has("end_date")) {
    const v = str(patch.end_date, 10);
    if (v === "") {
      upd("end_date", null, ev.end_date);
      upd("end_at", null, ev.end_at);
    } else if (!isValidDateOnly(v)) {
      errors.push("结束日期格式应为 YYYY-MM-DD");
    } else {
      upd("end_date", v, ev.end_date);
      upd("end_at", null, ev.end_at);
    }
  }
  if (has("start_at")) {
    const v = str(patch.start_at, 40);
    if (v === "") upd("start_at", null, ev.start_at);
    else {
      const iso = toIso(v);
      if (!iso) errors.push("开始时间格式无法识别（应为 ISO 时间或 YYYY-MM-DD）");
      else upd("start_at", iso, ev.start_at);
    }
  }
  if (has("end_at")) {
    const v = str(patch.end_at, 40);
    if (v === "") upd("end_at", null, ev.end_at);
    else {
      const iso = toIso(v);
      if (!iso) errors.push("结束时间格式无法识别（应为 ISO 时间或 YYYY-MM-DD）");
      else upd("end_at", iso, ev.end_at);
    }
  }
  if (has("reg_deadline")) {
    const v = str(patch.reg_deadline, 40);
    if (v === "") {
      upd("reg_deadline", null, ev.reg_deadline);
      if (!has("deadline_kind")) upd("deadline_kind", "unknown", ev.deadline_kind);
    } else {
      const iso = normalizeDeadline(v);
      const isoDate = iso ? iso.slice(0, 10) : "";
      if (!iso || !isValidDateOnly(isoDate)) errors.push("报名截止时间格式无法识别（应为 YYYY-MM-DD 或 ISO 时间）");
      else {
        upd("reg_deadline", iso, ev.reg_deadline);
        if (!has("deadline_kind")) upd("deadline_kind", "registration", ev.deadline_kind);
      }
    }
  }
  if (has("deadline_kind")) {
    const k = str(patch.deadline_kind, 16).toLowerCase();
    if (!DEADLINE_KINDS.has(k)) errors.push("deadline_kind 应为 submission / registration / rolling / unknown");
    else upd("deadline_kind", k as DeadlineKind, ev.deadline_kind);
  }
  const effStart = (has("start_date") && isValidDateOnly(str(patch.start_date, 10)) ? str(patch.start_date, 10) : null) ?? (updates.start_date === null ? null : ev.start_date);
  const effEnd = (has("end_date") && isValidDateOnly(str(patch.end_date, 10)) ? str(patch.end_date, 10) : null) ?? (updates.end_date === null ? null : ev.end_date);
  if (effStart && effEnd && effEnd < effStart) errors.push("结束日期不能早于开始日期");
  if (effStart && has("reg_deadline") && isValidDateOnly(str(patch.reg_deadline, 10)) && str(patch.reg_deadline, 10) > effStart) {
    errors.push("报名截止日期不应晚于活动开始日期");
  }

  // --- URLs ---
  for (const field of ["official_url", "apply_url", "cover_image"] as const) {
    if (!has(field)) continue;
    const v = str(patch[field], 500);
    if (v === "") {
      upd(field, null, ev[field]);
      if (field !== "cover_image") {
        updates.link_status = "unknown";
        updates.link_checked_at = null;
      }
      continue;
    }
    const u = validHttpUrl(v);
    if (!u) {
      errors.push(`${field === "official_url" ? "官方链接" : field === "apply_url" ? "报名链接" : "封面图"}必须是 http/https 链接`);
      continue;
    }
    upd(field, u, ev[field]);
    if (field !== "cover_image") {
      updates.link_status = "unknown";
      updates.link_checked_at = null;
    }
  }

  // --- Prize ---
  if (has("prize_raw")) {
    const v = str(patch.prize_raw, 200);
    upd("prize_raw", v || null, ev.prize_raw);
    const parsed = v ? parsePrizeText(v) : null;
    if (!has("prize_cny")) upd("prize_cny", parsed?.cny ?? null, ev.prize_cny);
    if (!has("prize_amount")) upd("prize_amount", parsed?.amount ?? null, ev.prize_amount);
    if (!has("prize_currency")) upd("prize_currency", parsed?.currency ?? null, ev.prize_currency);
  }
  if (has("prize_amount")) {
    const n = num(patch.prize_amount, 0, 1e12);
    if (patch.prize_amount !== "" && patch.prize_amount !== null && n === null) errors.push("奖金金额无效");
    else upd("prize_amount", n, ev.prize_amount);
  }
  if (has("prize_currency")) upd("prize_currency", str(patch.prize_currency, 8).toUpperCase() || null, ev.prize_currency);
  if (has("prize_cny")) {
    const n = num(patch.prize_cny, 0, 1e12);
    if (patch.prize_cny !== "" && patch.prize_cny !== null && n === null) errors.push("奖金（人民币）金额无效");
    else upd("prize_cny", n, ev.prize_cny);
  }

  // --- Eligibility / team ---
  if (has("eligibility_raw")) upd("eligibility_raw", str(patch.eligibility_raw, 500) || null, ev.eligibility_raw);
  if (has("team_min")) {
    const n = num(patch.team_min, 1, 50);
    if (patch.team_min !== "" && patch.team_min !== null && n === null) errors.push("队伍人数下限需为 1–50");
    else upd("team_min", n, ev.team_min);
  }
  if (has("team_max")) {
    const n = num(patch.team_max, 1, 50);
    if (patch.team_max !== "" && patch.team_max !== null && n === null) errors.push("队伍人数上限需为 1–50");
    else upd("team_max", n, ev.team_max);
  }
  const effMin = (updates.team_min !== undefined ? updates.team_min : ev.team_min) as number | null;
  const effMax = (updates.team_max !== undefined ? updates.team_max : ev.team_max) as number | null;
  if (effMin !== null && effMax !== null && effMax < effMin) errors.push("队伍人数上限不能小于下限");
  if (has("team_raw")) upd("team_raw", str(patch.team_raw, 120) || null, ev.team_raw);

  // --- Registration fee ---
  if (has("cost")) {
    const c = str(patch.cost, 8).toLowerCase();
    if (!COSTS.has(c)) errors.push("报名费用状态应为 free / paid / unknown");
    else upd("cost", c, ev.cost);
  }
  if (has("fee_raw")) {
    const v = str(patch.fee_raw, 120);
    upd("fee_raw", v || null, ev.fee_raw);
    const parsed = v ? parseFeeInput(v) : null;
    if (parsed && parsed.cost !== "unknown") {
      if (!has("cost")) upd("cost", parsed.cost, ev.cost);
      if (!has("fee_amount")) upd("fee_amount", parsed.amount, ev.fee_amount);
      if (!has("fee_currency")) upd("fee_currency", parsed.currency, ev.fee_currency);
      if (!has("fee_cny")) {
        const cny = parsed.cny ?? (parsed.amount != null && parsed.currency ? toCny(parsed.amount, parsed.currency) : null);
        upd("fee_cny", cny, ev.fee_cny);
      }
      updates.fee_per_team = parsed.perTeam ? 1 : 0;
      updates.fee_evidence = parsed.evidence;
    } else if (v === "") {
      if (!has("cost")) upd("cost", "unknown", ev.cost);
      if (!has("fee_amount")) upd("fee_amount", null, ev.fee_amount);
      if (!has("fee_currency")) upd("fee_currency", null, ev.fee_currency);
      if (!has("fee_cny")) upd("fee_cny", null, ev.fee_cny);
    } else {
      errors.push("报名费用无法识别：请填「免费」或包含币种与金额，例如 ¥50 / S$68");
    }
  }
  if (has("fee_amount")) {
    const n = num(patch.fee_amount, 0, 1e9);
    if (patch.fee_amount !== "" && patch.fee_amount !== null && n === null) errors.push("报名费金额无效");
    else upd("fee_amount", n, ev.fee_amount);
  }
  if (has("fee_currency")) upd("fee_currency", str(patch.fee_currency, 8).toUpperCase() || null, ev.fee_currency);
  if (has("fee_cny")) {
    const n = num(patch.fee_cny, 0, 1e9);
    if (patch.fee_cny !== "" && patch.fee_cny !== null && n === null) errors.push("报名费（人民币）金额无效");
    else upd("fee_cny", n, ev.fee_cny);
  }

  // --- Flags / notes ---
  if (has("featured")) {
    const b = bool(patch.featured);
    if (b === null) errors.push("featured 应为布尔值");
    else upd("featured", b ? 1 : 0, ev.featured ?? 0);
  }
  if (has("curated_note")) upd("curated_note", str(patch.curated_note, 500) || null, ev.curated_note ?? null);
  if (has("is_active")) {
    const b = bool(patch.is_active);
    if (b === null) errors.push("is_active 应为布尔值");
    else upd("is_active", b ? 1 : 0, ev.is_active);
  }

  // --- Collection fields (stored in separate tables) ---
  const nextCategories = has("categories") ? strList(patch.categories, 13, 24) : null;
  const nextEligibility = has("eligibility") ? strList(patch.eligibility, 6, 24) : null;
  const nextTags = has("tags") ? strList(patch.tags, 24, 40) : null;
  if (nextEligibility) {
    const bad = nextEligibility.filter((k) => !ELIGIBILITY_KEYS.has(k));
    if (bad.length > 0) errors.push(`参赛资格取值无效：${bad.join(", ")}`);
  }
  if (nextCategories && !setEquals(getCollection(db, eventId, "event_categories", "category"), nextCategories)) applied.push("categories");
  if (nextEligibility && !setEquals(getCollection(db, eventId, "event_eligibility", "key"), nextEligibility)) applied.push("eligibility");
  if (nextTags && !setEquals(getCollection(db, eventId, "event_tags", "tag"), nextTags)) applied.push("tags");

  if (applied.length === 0) return { ok: errors.length === 0, applied: [], errors };

  const effIsActive = updates.is_active !== undefined ? updates.is_active === 1 : ev.is_active === 1;

  transaction(db, () => {
    if (Object.keys(updates).length > 0) {
      const cols = Object.keys(updates);
      const sets = cols.map((c) => `${c} = ?`).join(", ");
      db.prepare(`UPDATE events SET ${sets}, updated_at = ? WHERE id = ?`).run(...(cols.map((c) => updates[c]) as never[]), ts, eventId);
    }
    if (nextCategories || nextEligibility || nextTags) {
      const cats = nextCategories ?? getCollection(db, eventId, "event_categories", "category");
      const el = nextEligibility ?? getCollection(db, eventId, "event_eligibility", "key");
      const tags = nextTags ?? getCollection(db, eventId, "event_tags", "tag");
      writeCollections(db, eventId, cats, el, tags);
    }
    const fresh = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as unknown as EventRow;
    // Diff meaningful fields against the stored row (only CHANGE_FIELDS are compared).
    recordChanges(db, eventId, ev, fresh, ts);
    db.prepare("UPDATE events SET manual_override = 1, verified_by = ?, last_verified_at = ?, quality_score = ? WHERE id = ?").run(
      actorLabel.slice(0, 60),
      ts,
      computeQuality(fresh as never),
      eventId,
    );
    if (effIsActive) indexEventFts(db, eventId);
    else db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(eventId);
  });

  return { ok: errors.length === 0, applied, errors };
}

function getCollection(db: DatabaseSync, eventId: number, table: string, col: string): string[] {
  return (db.prepare(`SELECT ${col} AS v FROM ${table} WHERE event_id = ?`).all(eventId) as { v: string }[]).map((r) => r.v);
}

function setEquals(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = new Set(a);
  return b.every((x) => sa.has(x));
}

// ---------------------------------------------------------------------------
// Feature / active flags
// ---------------------------------------------------------------------------

export function setFeatured(db: DatabaseSync, eventId: number, featured: boolean, actorLabel?: string, now: string = nowIso()): boolean {
  const res = db
    .prepare("UPDATE events SET featured = ?, updated_at = ?, verified_by = COALESCE(?, verified_by), last_verified_at = ? WHERE id = ?")
    .run(featured ? 1 : 0, now, actorLabel ?? null, now, eventId);
  return res.changes > 0;
}

/**
 * Hide (is_active=0, drop from FTS) or restore (is_active=1, re-merge from sources / re-index).
 * Curated events keep their manual_override fields on restore; source-driven events are force-refreshed.
 */
export function setEventActive(db: DatabaseSync, eventId: number, active: boolean, note?: string | null, now: string = nowIso()): { ok: boolean; error?: string } {
  const ev = db.prepare("SELECT id, is_active, merged_into, manual_override FROM events WHERE id = ?").get(eventId) as
    | { id: number; is_active: number; merged_into: number | null; manual_override: number }
    | undefined;
  if (!ev) return { ok: false, error: "赛事不存在" };
  if (ev.merged_into) return { ok: false, error: "该赛事已合并到其它条目，无法单独隐藏或恢复" };

  if (!active) {
    db.prepare("UPDATE events SET is_active = 0, updated_at = ? WHERE id = ?").run(now, eventId);
    if (note) db.prepare("UPDATE events SET curated_note = ? WHERE id = ?").run(note.slice(0, 500), eventId);
    db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(eventId);
    return { ok: true };
  }

  const srcCount = (db.prepare("SELECT COUNT(*) AS n FROM event_sources WHERE event_id = ? AND is_active = 1").get(eventId) as { n: number }).n;
  if (srcCount === 0) return { ok: false, error: "该赛事没有可用的来源记录，无法恢复" };

  if (ev.manual_override) {
    // Curated fields win: just re-activate and rebuild the FTS row without re-merging source values.
    db.prepare("UPDATE events SET is_active = 1, updated_at = ? WHERE id = ?").run(now, eventId);
    indexEventFts(db, eventId);
  } else {
    db.prepare("UPDATE events SET is_active = 1 WHERE id = ?").run(eventId);
    refreshEvent(db, eventId, { force: true });
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Submission review
// ---------------------------------------------------------------------------

export interface SubmissionRow {
  id: number;
  title: string;
  organizer: string | null;
  official_url: string | null;
  apply_url: string | null;
  mode: string | null;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  prize_raw: string | null;
  description: string | null;
  contact: string | null;
  submitter: string | null;
  status: string;
  event_id: number | null;
  fee_raw: string | null;
  email: string | null;
  user_id: number | null;
  reviewer_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface ApproveResult {
  ok: boolean;
  eventId?: number;
  slug?: string;
  merged: boolean;
  errors: string[];
}

function submissionToInput(s: SubmissionRow): ManualEventInput {
  return {
    title: s.title,
    organizer: s.organizer,
    official_url: s.official_url,
    apply_url: s.apply_url,
    start_date: s.start_date,
    end_date: s.end_date,
    reg_deadline: s.reg_deadline,
    mode: s.mode,
    city: s.city,
    prize_raw: s.prize_raw,
    description: s.description,
    fee_raw: s.fee_raw,
  };
}

/**
 * Approve a pending submission.
 *  - With `merge_into_event_id`: attach the submission as a second `manual` source record on that
 *    event (external_id = `submission:<id>`), then refresh the event.
 *  - Otherwise: create a new curated event via `createManualEvent`.
 * Marks the submission approved and stores event_id / reviewed_at / reviewer_note.
 */
export function approveSubmission(
  db: DatabaseSync,
  submissionId: number,
  actor: { id?: number | null; label: string },
  opts: { merge_into_event_id?: number | null; reviewer_note?: string | null } = {},
  now: Date = new Date(),
): ApproveResult {
  void actor;
  const s = db.prepare("SELECT * FROM submissions WHERE id = ?").get(submissionId) as unknown as SubmissionRow | undefined;
  if (!s) return { ok: false, merged: false, errors: ["投稿不存在"] };
  if (s.status === "approved") return { ok: false, merged: false, errors: ["该投稿已通过审核"] };
  const ts = now.toISOString();
  const note = str(opts.reviewer_note, 500) || null;

  if (opts.merge_into_event_id) {
    const target = Number(opts.merge_into_event_id);
    const ev = db.prepare("SELECT id, slug, merged_into, manual_override FROM events WHERE id = ?").get(target) as
      | { id: number; slug: string; merged_into: number | null; manual_override: number }
      | undefined;
    if (!ev) return { ok: false, merged: false, errors: ["要合并到的赛事不存在"] };
    if (ev.merged_into) return { ok: false, merged: false, errors: ["该赛事已合并到其它条目，请选择合并后的主条目"] };

    ensureManualSource(db);
    const externalId = `submission:${s.id}`;
    const existing = db.prepare("SELECT id, event_id FROM event_sources WHERE source_id = ? AND external_id = ?").get(MANUAL_SOURCE_ID, externalId) as { id: number; event_id: number } | undefined;
    if (existing && existing.event_id !== target) return { ok: false, merged: false, errors: ["该投稿的来源记录已关联到其它赛事"] };

    const { draft, errors } = draftFromInput(submissionToInput(s), externalId, now);
    if (errors.length > 0) return { ok: false, merged: false, errors };
    const rec = finalizeRecord(draft, now);

    transaction(db, () => {
      if (existing) {
        db.prepare(
          "UPDATE event_sources SET is_active = 1, title = ?, extracted_json = ?, source_url = ?, apply_url = ?, raw_hash = ?, last_seen_at = ?, last_changed_at = ?, verified_at = ? WHERE id = ?",
        ).run(rec.title, JSON.stringify(rec), rec.sourceUrl || rec.applyUrl || "", rec.applyUrl, hashOf(JSON.stringify(rec)), ts, ts, ts, existing.id);
      } else {
        db.prepare(
          `INSERT INTO event_sources (event_id, source_id, external_id, source_url, apply_url, title, raw_hash, extracted_json, confidence, is_active, first_seen_at, last_seen_at, last_changed_at, verified_at)
           VALUES (?,?,?,?,?,?,?,?,1,1,?,?,?,?)`,
        ).run(target, MANUAL_SOURCE_ID, externalId, rec.sourceUrl || rec.applyUrl || "", rec.applyUrl, rec.title, hashOf(JSON.stringify(rec)), JSON.stringify(rec), ts, ts, ts, ts);
      }
      db.prepare("UPDATE events SET is_active = 1, updated_at = ? WHERE id = ?").run(ts, target);
      if (ev.manual_override) {
        // Keep curated fields; only refresh provenance counters + search index.
        db.prepare(
          "UPDATE events SET source_count = (SELECT COUNT(DISTINCT source_id) FROM event_sources WHERE event_id = ? AND is_active = 1), trust_score = MAX(COALESCE(trust_score, 0), 1.0) WHERE id = ?",
        ).run(target, target);
        indexEventFts(db, target);
      } else {
        refreshEvent(db, target, { force: true });
      }
      db.prepare("UPDATE submissions SET status = 'approved', event_id = ?, reviewed_at = ?, reviewer_note = ? WHERE id = ?").run(target, ts, note, s.id);
    });
    return { ok: true, eventId: target, slug: ev.slug, merged: true, errors: [] };
  }

  const created = createManualEvent(db, { ...submissionToInput(s), submission_id: s.id }, now);
  if (!created.ok || !created.id) return { ok: false, merged: false, errors: created.errors };
  db.prepare("UPDATE submissions SET status = 'approved', event_id = ?, reviewed_at = ?, reviewer_note = ? WHERE id = ?").run(created.id, ts, note, s.id);
  return { ok: true, eventId: created.id, slug: created.slug, merged: false, errors: [] };
}

export function rejectSubmission(db: DatabaseSync, submissionId: number, note?: string | null, now: Date = new Date()): { ok: boolean; error?: string } {
  const s = db.prepare("SELECT id FROM submissions WHERE id = ?").get(submissionId) as { id: number } | undefined;
  if (!s) return { ok: false, error: "投稿不存在" };
  db.prepare("UPDATE submissions SET status = 'rejected', reviewed_at = ?, reviewer_note = ? WHERE id = ?").run(now.toISOString(), str(note, 500) || null, submissionId);
  return { ok: true };
}

export function reopenSubmission(db: DatabaseSync, submissionId: number): { ok: boolean; error?: string } {
  const s = db.prepare("SELECT id FROM submissions WHERE id = ?").get(submissionId) as { id: number } | undefined;
  if (!s) return { ok: false, error: "投稿不存在" };
  db.prepare("UPDATE submissions SET status = 'pending', reviewed_at = NULL, reviewer_note = NULL, event_id = NULL WHERE id = ?").run(submissionId);
  return { ok: true };
}

/** Resolve an event reference by numeric id (optionally "#12") or slug. */
export function resolveEventRef(db: DatabaseSync, raw: string | number | null | undefined): { id: number; slug: string; title: string; merged_into: number | null } | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/^#/, "");
  if (!s) return null;
  const n = Number(s);
  if (Number.isInteger(n) && n > 0) {
    const r = db.prepare("SELECT id, slug, title, merged_into FROM events WHERE id = ?").get(n) as { id: number; slug: string; title: string; merged_into: number | null } | undefined;
    return r ?? null;
  }
  const r = db.prepare("SELECT id, slug, title, merged_into FROM events WHERE slug = ?").get(s) as { id: number; slug: string; title: string; merged_into: number | null } | undefined;
  return r ?? null;
}

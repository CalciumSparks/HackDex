import type { DatabaseSync } from "node:sqlite";
import type { EventRow, NormalizedRecord, SourceDef } from "../types";
import { ADAPTERS, ADAPTER_IDS, type SourceEntry } from "./sources/index";
import { finalizeRecord, type RecordDraft } from "./normalize";
import { mergeAttached, type AttachedRecord } from "./merge";
import {
  REVIEW_THRESHOLD,
  STRONG_THRESHOLD,
  eligibleForAutoMerge,
  findDuplicatePairs,
  isReviewWorthy,
  prepare,
  scorePair,
  slugify,
  fallbackSlug,
  parseFieldSources,
  uniqueSlug,
  type DedupeCandidate,
} from "../dedupe";
import { jsonParse, nowIso, transaction } from "../db";
import { recordChanges } from "../changes";
import type { SourceContext } from "./sources/types";

// ---------------------------------------------------------------------------
// Source registration
// ---------------------------------------------------------------------------

export function registerSources(db: DatabaseSync): SourceDef[] {
  const all: SourceDef[] = [];
  for (const id of ADAPTER_IDS) {
    const s = ADAPTERS[id].source;
    all.push(s);
    db.prepare(
      `INSERT INTO sources (id, name, kind, homepage, fetch_interval_minutes, trust_weight, robots_policy, adapter_config, enabled, created_at)
       VALUES (?,?,?,?,?,?,?,?,1,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, kind=excluded.kind, homepage=excluded.homepage,
         fetch_interval_minutes=excluded.fetch_interval_minutes, trust_weight=excluded.trust_weight,
         robots_policy=excluded.robots_policy, adapter_config=excluded.adapter_config`,
    ).run(s.id, s.name, s.kind, s.homepage, s.fetchIntervalMinutes, s.trustWeight, s.robotsPolicy, JSON.stringify(s.adapterConfig), nowIso());
  }
  return all;
}

export function loadSources(db: DatabaseSync): Map<string, SourceDef> {
  const rows = db.prepare("SELECT id, name, kind, homepage, fetch_interval_minutes, trust_weight, robots_policy, adapter_config FROM sources").all() as Record<string, unknown>[];
  const map = new Map<string, SourceDef>();
  for (const r of rows) {
    map.set(String(r.id), {
      id: String(r.id),
      name: String(r.name),
      kind: r.kind as SourceDef["kind"],
      homepage: String(r.homepage),
      fetchIntervalMinutes: Number(r.fetch_interval_minutes),
      trustWeight: Number(r.trust_weight),
      robotsPolicy: String(r.robots_policy),
      adapterConfig: jsonParse(String(r.adapter_config), {}),
    });
  }
  return map;
}

function trustOf(db: DatabaseSync, sourceId: string): number {
  const r = db.prepare("SELECT trust_weight FROM sources WHERE id = ?").get(sourceId) as { trust_weight: number } | undefined;
  return r?.trust_weight ?? 0.5;
}

// ---------------------------------------------------------------------------
// Event write helpers
// ---------------------------------------------------------------------------

const EVENT_COLUMNS = [
  "title", "title_alt", "summary", "description", "organizer", "organizer_url", "mode",
  "city", "city_en", "region", "country", "country_code", "continent", "venue", "lat", "lng", "geo_confidence",
  "start_at", "end_at", "start_date", "end_date", "reg_deadline", "deadline_kind", "reg_start_at",
  "official_url", "apply_url", "cover_image", "prize_raw", "prize_amount", "prize_currency", "prize_cny",
  "team_min", "team_max", "team_raw", "eligibility_raw", "fee_raw", "fee_amount", "fee_currency", "fee_cny", "fee_evidence", "fee_per_team", "cost", "participants_count",
  "locale", "source_count", "quality_score", "trust_score", "field_sources", "field_confidence", "last_verified_at",
] as const;

export function insertEvent(db: DatabaseSync, merged: ReturnType<typeof mergeAttached>, slugBase: string, externalId: string, now: string): number {
  const f = merged.fields;
  const slugifyBase = slugify(f.title);
  const base = slugifyBase.length >= 3 ? slugifyBase : fallbackSlug(f.title, f.start_date, externalId);
  const slug = uniqueSlug(base, (s) => !!db.prepare("SELECT 1 FROM events WHERE slug = ?").get(s));
  const vals: unknown[] = [
    f.title, f.title_alt, f.summary, f.description, f.organizer, f.organizer_url, f.mode,
    f.city, f.city_en, f.region, f.country, f.country_code, f.continent, f.venue, f.lat, f.lng, f.geo_confidence,
    f.start_at, f.end_at, f.start_date, f.end_date, f.reg_deadline, f.deadline_kind, f.reg_start_at,
    f.official_url, f.apply_url, f.cover_image, f.prize_raw, f.prize_amount, f.prize_currency, f.prize_cny,
    f.team_min, f.team_max, f.team_raw, f.eligibility_raw, f.fee_raw, f.fee_amount, f.fee_currency, f.fee_cny, f.fee_evidence, f.fee_per_team, f.cost, f.participants_count,
    f.locale, f.source_count, f.quality_score, f.trust_score, f.field_sources, JSON.stringify(merged.fieldConfidence), f.last_verified_at,
  ];
  const cols = ["slug", ...EVENT_COLUMNS, "created_at", "updated_at"];
  const placeholders = cols.map(() => "?").join(",");
  const res = db.prepare(`INSERT INTO events (${cols.join(",")}) VALUES (${placeholders})`).run(slug, ...(vals as never[]), now, now);
  const id = Number(res.lastInsertRowid);
  writeCollections(db, id, merged.categories, merged.eligibility, merged.tags);
  indexEventFts(db, id);
  return id;
}

/** Rebuild the whole FTS index from the events table (cheap at this scale; run after bulk changes). */
export function reindexAll(db: DatabaseSync): number {
  db.exec("DELETE FROM events_fts");
  const rows = db.prepare("SELECT id FROM events WHERE is_active = 1 AND merged_into IS NULL").all() as { id: number }[];
  for (const r of rows) indexEventFts(db, r.id);
  return rows.length;
}

export function writeCollections(db: DatabaseSync, eventId: number, categories: string[], eligibility: string[], tags: string[]): void {
  db.prepare("DELETE FROM event_categories WHERE event_id = ?").run(eventId);
  db.prepare("DELETE FROM event_eligibility WHERE event_id = ?").run(eventId);
  db.prepare("DELETE FROM event_tags WHERE event_id = ?").run(eventId);
  const ci = db.prepare("INSERT OR IGNORE INTO event_categories (event_id, category) VALUES (?,?)");
  for (const c of categories) ci.run(eventId, c);
  const ei = db.prepare("INSERT OR IGNORE INTO event_eligibility (event_id, key) VALUES (?,?)");
  for (const e of eligibility) ei.run(eventId, e);
  const ti = db.prepare("INSERT OR IGNORE INTO event_tags (event_id, tag) VALUES (?,?)");
  for (const t of tags) ti.run(eventId, t);
}

/** Re-merge an event from all its active source records. Respects manual overrides. */
export function refreshEvent(db: DatabaseSync, eventId: number, opts: { force?: boolean } = {}): void {
  const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId) as (EventRow & { manual_override: number; merged_into: number | null }) | undefined;
  if (!ev || ev.merged_into) return;
  const rows = db
    .prepare(
      `SELECT es.source_id, es.extracted_json, es.verified_at, COALESCE(s.trust_weight, 0.5) AS trust_weight
       FROM event_sources es LEFT JOIN sources s ON s.id = es.source_id
       WHERE es.event_id = ? AND es.is_active = 1`,
    )
    .all(eventId) as { source_id: string; extracted_json: string; verified_at: string | null; trust_weight: number }[];

  const attached: AttachedRecord[] = rows
    .map((r) => {
      const rec = jsonParse<NormalizedRecord | null>(r.extracted_json, null);
      if (!rec) return null;
      if (r.verified_at) rec.verifiedAt = r.verified_at;
      return { rec, trust: r.trust_weight, sourceId: r.source_id } as AttachedRecord;
    })
    .filter((x): x is AttachedRecord => x !== null);

  const now = nowIso();
  if (attached.length === 0) {
    db.prepare("UPDATE events SET is_active = 0, updated_at = ? WHERE id = ?").run(now, eventId);
    db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(eventId);
    return;
  }

  const merged = mergeAttached(attached);
  if (ev.manual_override && !opts.force) {
    // Manual edits win: keep the curated fields, but still refresh derived collection tables & provenance.
    writeCollections(db, eventId, [...new Set([...merged.categories, ...getEventCollection(db, eventId, "event_categories", "category")])], merged.eligibility, [...new Set([...merged.tags, ...getEventCollection(db, eventId, "event_tags", "tag")])]);
    db.prepare("UPDATE events SET source_count = ?, trust_score = ?, updated_at = ?, is_active = 1 WHERE id = ?").run(merged.fields.source_count, merged.fields.trust_score, now, eventId);
  } else {
    const f = merged.fields;
    // Append a change-log row for each meaningful field that differs from the stored event
    // (deadline moved, title fixed, prize changed…). Pure updated_at churn is ignored.
    recordChanges(db, eventId, ev, f, now);
    const sets = EVENT_COLUMNS.map((c) => `${c} = ?`).join(", ");
    const vals = EVENT_COLUMNS.map((c) => (f as Record<string, unknown>)[c] ?? null);
    const urlChanged = (ev.official_url ?? null) !== (f.official_url ?? null) || (ev.apply_url ?? null) !== (f.apply_url ?? null);
    db.prepare(`UPDATE events SET ${sets}, field_confidence = ?, is_active = 1, updated_at = ?${urlChanged ? ", link_status = 'unknown', link_checked_at = NULL" : ""} WHERE id = ?`).run(
      ...(vals as never[]),
      JSON.stringify(merged.fieldConfidence),
      now,
      eventId,
    );
    writeCollections(db, eventId, merged.categories, merged.eligibility, merged.tags);
  }
  indexEventFts(db, eventId);
}

function getEventCollection(db: DatabaseSync, eventId: number, table: string, col: string): string[] {
  const rows = db.prepare(`SELECT ${col} AS v FROM ${table} WHERE event_id = ?`).all(eventId) as { v: string }[];
  return rows.map((r) => r.v);
}

/** (Re)build the FTS row for one event. Chinese text is segmented into character bigrams so that
 *  the unicode61 tokenizer can match substrings ("智能体" → "智能 能体"). */
export function indexEventFts(db: DatabaseSync, eventId: number): void {
  const e = db.prepare("SELECT id, title, title_alt, summary, organizer, city, city_en, country, description, is_active FROM events WHERE id = ?").get(eventId) as
    | { id: number; title: string; title_alt: string | null; summary: string | null; organizer: string | null; city: string | null; city_en: string | null; country: string | null; description: string | null; is_active: number }
    | undefined;
  db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(eventId);
  if (!e || !e.is_active) return;
  const cats = getEventCollection(db, eventId, "event_categories", "category").join(" ");
  const tags = getEventCollection(db, eventId, "event_tags", "tag").join(" ");
  const el = getEventCollection(db, eventId, "event_eligibility", "key").join(" ");
  const ftsInsert = db.prepare("INSERT INTO events_fts (rowid, title, summary, organizer, city, categories, tags, description) VALUES (?,?,?,?,?,?,?,?)");
  ftsInsert.run(
    eventId,
    segment(e.title) + (e.title_alt ? " " + segment(e.title_alt) : ""),
    segment(e.summary ?? ""),
    segment(e.organizer ?? ""),
    segment([e.city, e.city_en, e.country].filter(Boolean).join(" ")),
    cats,
    segment(tags) + " " + el,
    segment((e.description ?? "").slice(0, 3000)),
  );
}

/** Segment CJK runs into overlapping bigrams (plus the original run) for FTS matching. */
export function segment(text: string): string {
  if (!text) return "";
  return text.replace(/[\u3400-\u9fff]+/g, (run) => {
    if (run.length <= 1) return run;
    const parts: string[] = [];
    for (let i = 0; i < run.length - 1; i++) parts.push(run.slice(i, i + 2));
    return parts.join(" ");
  });
}

// ---------------------------------------------------------------------------
// Attaching a record to an event
// ---------------------------------------------------------------------------

export function findStrongMatch(db: DatabaseSync, rec: NormalizedRecord): number | null {
  const candidates = db
    .prepare(
      `SELECT id, title, organizer, start_date, end_date, city_en, country_code, official_url, apply_url, mode
       FROM events WHERE is_active = 1 AND merged_into IS NULL AND id NOT IN (
         SELECT event_id FROM event_sources WHERE source_id = ? AND external_id = ?
       )`,
    )
    .all(rec.sourceId, rec.externalId) as unknown as DedupeCandidate[];
  if (candidates.length === 0) return null;

  const probe = prepare({
    id: 0, title: rec.title, organizer: rec.organizer, start_date: rec.startDate, end_date: rec.endDate,
    city_en: rec.cityEn ?? rec.cityZh, country_code: rec.countryCode, official_url: rec.applyUrl ?? rec.sourceUrl, apply_url: rec.applyUrl ?? rec.sourceUrl,
  });
  let best: { id: number; total: number; titleScore: number } | null = null;
  // Blocking: cheap prefilter before the full scoring.
  const tokens = new Set(probe.t.words);
  const bigrams = new Set(probe.t.bigrams);
  for (const c of candidates) {
    const prep = prepare(c);
    const sharesWord = prep.t.words.some((w) => tokens.has(w));
    const sharesBase = !!probe.t.base && !!prep.t.base && probe.t.base.slice(0, 3) === prep.t.base.slice(0, 3);
    const sharesBigram = prep.t.bigrams.some((b) => bigrams.has(b));
    const sameHost = !!prep.host && prep.host === probe.host;
    const sameOrg = probe.org.length >= 3 && prep.org.length >= 3 && (probe.org.includes(prep.org) || prep.org.includes(probe.org));
    if (!sharesWord && !sharesBase && !sharesBigram && !sameHost && !sameOrg) continue;
    const score = scorePair(probe, prep);
    if (score.total >= STRONG_THRESHOLD && eligibleForAutoMerge({ total: score.total, titleScore: score.titleScore, reasons: score.reasons })) {
      if (!best || score.total > best.total) best = { id: c.id, total: score.total, titleScore: score.titleScore };
    }
  }
  return best?.id ?? null;
}

export function upsertRecord(db: DatabaseSync, rec: NormalizedRecord, trust: number, stats: IngestStats): void {
  const rawHash = hashRecord(rec);
  const existing = db
    .prepare("SELECT id, event_id, raw_hash, is_active, verified_at FROM event_sources WHERE source_id = ? AND external_id = ?")
    .get(rec.sourceId, rec.externalId) as { id: number; event_id: number; raw_hash: string; is_active: number; verified_at: string | null } | undefined;
  const now = nowIso();

  if (existing) {
    // Follow the merge chain if this source record was merged into another canonical event.
    let eventId = existing.event_id;
    const target = db.prepare("SELECT merged_into FROM events WHERE id = ?").get(eventId) as { merged_into: number | null } | undefined;
    if (target?.merged_into) eventId = target.merged_into;

    const changed = existing.raw_hash !== rawHash || existing.is_active === 0 || eventId !== existing.event_id;
    if (changed) {
      db.prepare(
        `UPDATE event_sources SET event_id = ?, source_url = ?, apply_url = ?, title = ?, raw_hash = ?, extracted_json = ?,
           confidence = ?, is_active = 1, last_seen_at = ?, last_changed_at = ?, verified_at = ?
         WHERE id = ?`,
      ).run(eventId, rec.sourceUrl, rec.applyUrl, rec.title, rawHash, JSON.stringify(rec), confidenceOf(rec), now, now, rec.verifiedAt ?? existing.verified_at, existing.id);
      stats.updated++;
      stats.touchedEvents.add(eventId);
      refreshEvent(db, eventId);
    } else {
      // Same content: only bump "last seen".
      db.prepare("UPDATE event_sources SET last_seen_at = ? WHERE id = ?").run(now, existing.id);
      stats.unchanged++;
    }
    return;
  }

  // New record: try to attach to an existing event, otherwise create a new one.
  const matchId = findStrongMatch(db, rec);
  let eventId: number;
  if (matchId) {
    eventId = matchId;
    stats.attached++;
  } else {
    const merged = mergeAttached([{ rec, trust, sourceId: rec.sourceId }]);
    eventId = insertEvent(db, merged, rec.title, rec.externalId, now);
    stats.created++;
  }
  db.prepare(
    `INSERT INTO event_sources (event_id, source_id, external_id, source_url, apply_url, title, raw_hash, extracted_json, confidence, is_active, first_seen_at, last_seen_at, last_changed_at, verified_at)
     VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?,?)`,
  ).run(eventId, rec.sourceId, rec.externalId, rec.sourceUrl, rec.applyUrl, rec.title, rawHash, JSON.stringify(rec), confidenceOf(rec), now, now, now, rec.verifiedAt);
  stats.touchedEvents.add(eventId);
  if (matchId) refreshEvent(db, eventId);
}

function confidenceOf(rec: NormalizedRecord): number {
  let f = 0;
  const checks = [rec.startDate, rec.regDeadline, rec.mode !== "unknown", rec.organizer, rec.prizeRaw || rec.prizeCny, rec.description, rec.coverImage, rec.eligibilityRaw, rec.categories.length > 0];
  for (const v of checks) if (v) f++;
  return Math.round((f / checks.length) * 100) / 100;
}

/**
 * Stable hash of the *semantic* content of a record. Fetch-time-only fields are excluded
 * (verifiedAt), and high-churn counters that change on nearly every scrape
 * (participantsCount / registrations) are excluded too so they don't force a re-merge of
 * the canonical event on every run — they are still refreshed in extracted_json when a
 * real change occurs. Together with the HTTP content hash in raw_fetches this gives
 * two-level incremental ingestion.
 */
function hashRecord(rec: NormalizedRecord): string {
  const { verifiedAt: _v, participantsCount: _p, ...sem } = rec;
  const s = JSON.stringify(sem);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

// ---------------------------------------------------------------------------
// Ingest run
// ---------------------------------------------------------------------------

export interface IngestStats {
  sourceId: string;
  fetched: number;
  created: number;
  attached: number;
  updated: number;
  unchanged: number;
  deactivated: number;
  errors: string[];
  durationMs: number;
  touchedEvents: Set<number>;
}

export interface RunResult {
  runId: number;
  sources: IngestStats[];
  autoMerged: number;
  candidatesAdded: number;
  totalEvents: number;
}

/** Sources whose listing is complete (vanished records can be deactivated). */
const COMPLETE_LISTING_SOURCES = new Set(["devpost", "mlh", "hackertrip", "hackathonweekly"]);

export async function runIngest(db: DatabaseSync, opts: { only?: string[]; quick?: boolean; log?: (msg: string) => void } = {}): Promise<RunResult> {
  const log = opts.log ?? ((m: string) => console.log(`[ingest] ${m}`));
  registerSources(db);
  const sources = loadSources(db);
  const ids = (opts.only && opts.only.length > 0 ? opts.only : ADAPTER_IDS).filter((id) => !!ADAPTERS[id]);

  const startedAt = nowIso();
  const runInsert = db.prepare("INSERT INTO runs (kind, started_at, status) VALUES (?,?,?)").run("ingest", startedAt, "running");
  const runId = Number(runInsert.lastInsertRowid);
  const allStats: IngestStats[] = [];

  for (const id of ids) {
    const adapter: SourceEntry = ADAPTERS[id];
    const t0 = Date.now();
    const stats: IngestStats = { sourceId: id, fetched: 0, created: 0, attached: 0, updated: 0, unchanged: 0, deactivated: 0, errors: [], durationMs: 0, touchedEvents: new Set() };
    const ctx: SourceContext = { now: new Date(), quick: opts.quick, log: (m) => log(`${id}: ${m}`) };
    log(`── ${adapter.source.name} (${id}) ──`);
    try {
      const drafts: RecordDraft[] = await adapter.fetch(ctx);
      const trust = trustOf(db, id);
      const seen = new Set<string>();
      transaction(db, () => {
        for (const d of drafts) {
          const rec = finalizeRecord(d);
          const key = `${rec.sourceId}:${rec.externalId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          stats.fetched++;
          try {
            upsertRecord(db, rec, trust, stats);
          } catch (e) {
            stats.errors.push(`${rec.externalId}: ${(e as Error).message}`);
          }
        }
      });
      // Deactivate records that disappeared from a complete listing (only when the fetch looked healthy).
      if (COMPLETE_LISTING_SOURCES.has(id) && drafts.length > 0) {
        const attachedIds = db.prepare("SELECT id, external_id, event_id FROM event_sources WHERE source_id = ? AND is_active = 1").all(id) as { id: number; external_id: string; event_id: number }[];
        transaction(db, () => {
          for (const row of attachedIds) {
            if (seen.has(`${id}:${row.external_id}`)) continue;
            db.prepare("UPDATE event_sources SET is_active = 0, last_changed_at = ? WHERE id = ?").run(nowIso(), row.id);
            stats.deactivated++;
            stats.touchedEvents.add(row.event_id);
            refreshEvent(db, row.event_id);
          }
        });
      }
      db.prepare("UPDATE sources SET last_run_at = ?, last_status = ?, last_error = NULL, last_record_count = ? WHERE id = ?").run(nowIso(), "ok", stats.fetched, id);
      log(`${id}: fetched ${stats.fetched}, created ${stats.created}, attached ${stats.attached}, updated ${stats.updated}, unchanged ${stats.unchanged}, deactivated ${stats.deactivated}, errors ${stats.errors.length}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      stats.errors.push(msg);
      db.prepare("UPDATE sources SET last_run_at = ?, last_status = ?, last_error = ?, last_record_count = 0 WHERE id = ?").run(nowIso(), "error", msg, id);
      log(`${id}: FAILED — ${msg}`);
    }
    stats.durationMs = Date.now() - t0;
    allStats.push(stats);
  }

  // Duplicate detection + auto-merge after all sources are in.
  const { autoMerged, candidatesAdded } = resolveDuplicates(db, { log });
  reindexAll(db);

  const summary = allStats.map((s) => ({
    sourceId: s.sourceId, fetched: s.fetched, created: s.created, attached: s.attached, updated: s.updated, unchanged: s.unchanged,
    deactivated: s.deactivated, errors: s.errors.slice(0, 5), durationMs: s.durationMs,
  }));
  db.prepare("UPDATE runs SET finished_at = ?, status = ?, stats = ? WHERE id = ?").run(nowIso(), allStats.every((s) => s.errors.length === 0) ? "ok" : "partial", JSON.stringify(summary), runId);
  const totalEvents = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE is_active = 1 AND merged_into IS NULL").get() as { n: number }).n;
  return { runId, sources: allStats, autoMerged, candidatesAdded, totalEvents };
}

// ---------------------------------------------------------------------------
// Duplicate resolution
// ---------------------------------------------------------------------------

export function resolveDuplicates(db: DatabaseSync, opts: { log?: (m: string) => void; autoMerge?: boolean } = {}): { autoMerged: number; candidatesAdded: number } {
  const log = opts.log ?? (() => {});
  const autoMerge = opts.autoMerge ?? true;
  const rawEvents = db
    .prepare(
      `SELECT id, title, organizer, start_date, end_date, city_en, country_code, official_url, apply_url, mode,
         (SELECT group_concat(DISTINCT es.source_id) FROM event_sources es WHERE es.event_id = events.id AND es.is_active = 1) AS srcs
       FROM events WHERE is_active = 1 AND merged_into IS NULL`,
    )
    .all() as unknown as (DedupeCandidate & { srcs: string | null })[];
  const events: DedupeCandidate[] = rawEvents.map((e) => ({ ...e, sources: e.srcs ? e.srcs.split(",").filter(Boolean) : [] }));
  const pairs = findDuplicatePairs(events);
  let autoMerged = 0;
  let candidatesAdded = 0;

  transaction(db, () => {
    for (const p of pairs) {
      if (autoMerge && p.total >= STRONG_THRESHOLD && eligibleForAutoMerge(p)) {
        const ok = mergeEvents(db, Math.min(p.a, p.b), Math.max(p.a, p.b), "auto", p.total, p.reasons.join(", "));
        if (ok) {
          autoMerged++;
          log(`auto-merged ${p.a} + ${p.b} (score ${p.total.toFixed(2)}: ${p.reasons.join(", ")})`);
        }
        continue;
      }
      if (isReviewWorthy(p)) {
        const a = Math.min(p.a, p.b);
        const b = Math.max(p.a, p.b);
        // Skip pairs already linked by a merge in this loop.
        const alive = db.prepare("SELECT COUNT(*) AS n FROM events WHERE id IN (?,?) AND merged_into IS NULL AND is_active = 1").get(a, b) as { n: number };
        if (alive.n < 2) continue;
        const res = db
          .prepare(
            `INSERT INTO merge_candidates (event_a, event_b, score, title_score, reasons, decision, created_at)
             VALUES (?,?,?,?,?,'pending',?)
             ON CONFLICT(event_a, event_b) DO UPDATE SET score = excluded.score, title_score = excluded.title_score, reasons = excluded.reasons
             WHERE decision = 'pending'`,
          )
          .run(a, b, p.total, p.titleScore, JSON.stringify(p.reasons), nowIso());
        if (res.changes > 0) candidatesAdded++;
      }
    }
  });
  return { autoMerged, candidatesAdded };
}

/**
 * Merge event `fromId` into `intoId` (or pick the better survivor when `fromId`/`intoId` are given unordered).
 * Returns true when a merge happened.
 */
export function mergeEvents(db: DatabaseSync, idA: number, idB: number, method: "auto" | "manual", score?: number, note?: string): boolean {
  const fetchRow = (id: number) => db.prepare("SELECT * FROM events WHERE id = ?").get(id) as (EventRow & { manual_override: number; merged_into: number | null }) | undefined;
  const a = fetchRow(idA);
  const b = fetchRow(idB);
  if (!a || !b || a.id === b.id || a.merged_into || b.merged_into) return false;

  // Survivor: more sources → higher trust → higher quality → Chinese locale → older id.
  const rank = (e: typeof a) => [e.source_count, e.trust_score ?? 0, e.quality_score ?? 0, e.locale === "zh" ? 1 : 0, -e.id];
  const ra = rank(a), rb = rank(b);
  let cmp = 0;
  for (let i = 0; i < ra.length && cmp === 0; i++) cmp = (ra[i] as number) - (rb[i] as number);
  const [survivor, loser] = cmp >= 0 ? [a, b] : [b, a];

  const now = nowIso();
  // Move source records (unique(source_id, external_id) can't collide across two distinct events unless identical, which can't happen).
  db.prepare("UPDATE event_sources SET event_id = ?, is_active = 1, last_seen_at = ? WHERE event_id = ?").run(survivor.id, now, loser.id);
  db.prepare("UPDATE merge_candidates SET decision = 'merged', resolved_at = ? WHERE (event_a = ? AND event_b = ?) OR (event_a = ? AND event_b = ?)").run(now, loser.id, survivor.id, survivor.id, loser.id);
  // Any candidates that pointed at the loser now point at the survivor (dedupe, keeping the older row).
  const loserCands = db.prepare("SELECT * FROM merge_candidates WHERE (event_a = ? OR event_b = ?) AND decision = 'pending'").all(loser.id, loser.id) as { id: number; event_a: number; event_b: number }[];
  for (const c of loserCands) {
    const other = c.event_a === loser.id ? c.event_b : c.event_a;
    db.prepare("DELETE FROM merge_candidates WHERE id = ?").run(c.id);
    if (other === survivor.id) continue;
    const x = Math.min(other, survivor.id), y = Math.max(other, survivor.id);
    db.prepare(
      `INSERT OR IGNORE INTO merge_candidates (event_a, event_b, score, title_score, reasons, decision, created_at)
       VALUES (?,?,0,0,'["carried-over"]','pending',?)`,
    ).run(x, y, now);
  }

  // Retire the loser: keep the row for slug redirects and audit, remove from search & collections.
  db.prepare("UPDATE events SET merged_into = ?, is_active = 0, updated_at = ? WHERE id = ?").run(survivor.id, now, loser.id);
  db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(loser.id);
  db.prepare("INSERT INTO merge_log (from_event_id, into_event_id, score, method, note, snapshot, created_at) VALUES (?,?,?,?,?,?,?)").run(
    loser.id, survivor.id, score ?? null, method, note ?? null, JSON.stringify({ loser: { id: loser.id, slug: loser.slug, title: loser.title, sources: loser.source_count } }), now,
  );
  // If either had a manual override, the survivor keeps curated fields and we only refresh collections/provenance.
  if ((loser.manual_override || survivor.manual_override) && !survivor.manual_override) {
    db.prepare("UPDATE events SET manual_override = 1 WHERE id = ?").run(survivor.id);
    survivor.manual_override = 1;
  }
  refreshEvent(db, survivor.id);
  return true;
}

export function hashOf(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

export { parseFieldSources };

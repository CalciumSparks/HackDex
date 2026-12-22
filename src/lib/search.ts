import type { DatabaseSync } from "node:sqlite";
import type { EventRow, EventView } from "./types";
import { computeStatus, isLiveStatus } from "./status";
import { CATEGORIES, type Mode, type Status } from "./taxonomy";
import { countryByCode } from "./geo";

// ---------------------------------------------------------------------------
// Query shape
// ---------------------------------------------------------------------------

export interface SearchQuery {
  q: string;
  categories: string[];
  modes: Mode[];
  statuses: Status[];
  /** "live" (default) excludes ended/closed events; "all" includes everything; "ended" only finished ones. */
  scope: "live" | "all" | "ended";
  continents: string[];
  countries: string[];
  cities: string[];
  eligibility: string[];
  prizeMin: number | null;
  /** Days until registration deadline is at most this (null = no limit). */
  closingIn: number | null;
  /** YYYY-MM-DD range on event start date. */
  from: string | null;
  to: string | null;
  freeOnly: boolean;
  /** Registration fee facet: "free" | "paid" | "amount" (paid with a known amount). */
  fee: FeeFilter | null;
  sources: string[];
  sort: SortKey;
  page: number;
  pageSize: number;
}

export type SortKey = "relevance" | "deadline" | "soon" | "prize" | "newest" | "quality";

export type FeeFilter = "free" | "paid" | "amount";
export const FEE_FILTER_LABELS: Record<FeeFilter, string> = {
  free: "免费参加",
  paid: "需要报名费",
  amount: "已知报名费金额",
};

export const SORT_LABELS: Record<SortKey, string> = {
  relevance: "综合推荐",
  deadline: "报名截止最近",
  soon: "即将开始",
  prize: "奖金最高",
  newest: "最新收录",
  quality: "信息最完整",
};

export const DEFAULT_QUERY: SearchQuery = {
  q: "",
  categories: [],
  modes: [],
  statuses: [],
  scope: "live",
  continents: [],
  countries: [],
  cities: [],
  eligibility: [],
  prizeMin: null,
  closingIn: null,
  from: null,
  to: null,
  freeOnly: false,
  fee: null,
  sources: [],
  sort: "relevance",
  page: 1,
  pageSize: 24,
};

const VALID_MODES = new Set(["online", "offline", "hybrid", "unknown"]);
const VALID_STATUSES = new Set(["upcoming", "open", "closing_soon", "ongoing", "closed", "ended", "unknown"]);
const VALID_SORTS = new Set(["relevance", "deadline", "soon", "prize", "newest", "quality"]);
const VALID_CATEGORIES = new Set(CATEGORIES.map((c) => c.slug));

export function parseSearchParams(sp: Record<string, string | string[] | undefined>): SearchQuery {
  const one = (k: string): string => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] ?? "" : v ?? "";
  };
  const many = (k: string): string[] => {
    const v = sp[k];
    if (!v) return [];
    const arr = Array.isArray(v) ? v : v.split(",");
    return arr.map((s) => s.trim()).filter(Boolean);
  };
  const num = (k: string): number | null => {
    const v = parseFloat(one(k));
    return Number.isFinite(v) ? v : null;
  };
  const date = (k: string): string | null => {
    const v = one(k).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };

  const scopeRaw = one("scope");
  const scope = scopeRaw === "all" || scopeRaw === "ended" ? scopeRaw : "live";
  const sortRaw = one("sort");
  const sort = (VALID_SORTS.has(sortRaw) ? sortRaw : "relevance") as SortKey;
  const page = Math.max(1, Math.floor(num("page") ?? 1));

  return {
    q: one("q").trim().slice(0, 120),
    categories: many("category").filter((c) => VALID_CATEGORIES.has(c)),
    modes: many("mode").filter((m) => VALID_MODES.has(m)) as Mode[],
    statuses: many("status").filter((s) => VALID_STATUSES.has(s)) as Status[],
    scope,
    continents: many("continent"),
    countries: many("country"),
    cities: many("city"),
    eligibility: many("elig"),
    prizeMin: num("prize"),
    closingIn: num("closing"),
    from: date("from"),
    to: date("to"),
    freeOnly: one("free") === "1",
    fee: (["free", "paid", "amount"] as const).find((x) => x === one("fee")) ?? null,
    sources: many("source"),
    sort,
    page,
    pageSize: Math.min(60, Math.max(6, Math.floor(num("size") ?? DEFAULT_QUERY.pageSize))),
  };
}

export function queryToParams(q: SearchQuery): URLSearchParams {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.categories.length) p.set("category", q.categories.join(","));
  if (q.modes.length) p.set("mode", q.modes.join(","));
  if (q.statuses.length) p.set("status", q.statuses.join(","));
  if (q.scope !== "live") p.set("scope", q.scope);
  if (q.continents.length) p.set("continent", q.continents.join(","));
  if (q.countries.length) p.set("country", q.countries.join(","));
  if (q.cities.length) p.set("city", q.cities.join(","));
  if (q.eligibility.length) p.set("elig", q.eligibility.join(","));
  if (q.prizeMin !== null) p.set("prize", String(q.prizeMin));
  if (q.closingIn !== null) p.set("closing", String(q.closingIn));
  if (q.from) p.set("from", q.from);
  if (q.to) p.set("to", q.to);
  if (q.freeOnly) p.set("free", "1");
  if (q.fee) p.set("fee", q.fee);
  if (q.sources.length) p.set("source", q.sources.join(","));
  if (q.sort !== "relevance") p.set("sort", q.sort);
  if (q.page > 1) p.set("page", String(q.page));
  if (q.pageSize !== DEFAULT_QUERY.pageSize) p.set("size", String(q.pageSize));
  return p;
}

// ---------------------------------------------------------------------------
// FTS query builder (CJK-aware)
// ---------------------------------------------------------------------------

/** Split CJK runs into space-separated bigrams so the unicode61 tokenizer can index/match them. */
export function segmentQuery(text: string): string {
  return text.replace(/[\u3400-\u9fff]+/g, (run) => {
    if (run.length <= 2) return run;
    const parts: string[] = [];
    for (let i = 0; i < run.length - 1; i++) parts.push(run.slice(i, i + 2));
    return parts.join(" ");
  });
}

/**
 * Build an FTS5 MATCH expression from a free-text query.
 *  - Latin terms: prefix match ("agent"*), AND across terms
 *  - Pure CJK runs: phrase of bigrams ("黑客 客松") so the whole run must appear
 *  - Mixed tokens ("AI黑客松"): AND of each piece
 */
export function buildFtsQuery(q: string): string | null {
  const terms = q
    .replace(/["“”]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (terms.length === 0) return null;
  const parts: string[] = [];
  for (const raw of terms) {
    const lower = raw.toLowerCase();
    if (/[\u3400-\u9fff]/.test(lower)) {
      // Mixed token: split into CJK runs and latin runs.
      const mixed = lower.match(/[\u3400-\u9fff]+|[a-z0-9]+/g) ?? [];
      if (mixed.length > 1) {
        for (const piece of mixed) {
          if (/[\u3400-\u9fff]/.test(piece)) parts.push(cjkPhrase(piece));
          else if (piece.length >= 2) parts.push(prefixTerm(piece));
        }
      } else if (lower.length <= 2) {
        parts.push(`"${lower}"`);
      } else {
        parts.push(cjkPhrase(lower));
      }
    } else {
      const cleaned = lower.replace(/[^\p{L}\p{N}]/gu, "");
      if (cleaned.length >= 2) parts.push(prefixTerm(cleaned));
    }
  }
  return parts.length > 0 ? parts.join(" AND ") : null;
}

function cjkPhrase(run: string): string {
  const tokens: string[] = [];
  for (let i = 0; i < run.length - 1; i++) tokens.push(run.slice(i, i + 2));
  return `"${tokens.join(" ")}"`;
}

function prefixTerm(t: string): string {
  return `"${t.replace(/"/g, "")}"*`;
}

// ---------------------------------------------------------------------------
// Candidate loading
// ---------------------------------------------------------------------------

const SEP = "\u001f";

interface RawRow extends EventRow {
  cats: string | null;
  eligs: string | null;
  tags: string | null;
  fts_rank: number | null;
}

interface Loaded {
  view: EventView;
  bm25: number | null;
}

const EVENT_SELECT = `e.id, e.slug, e.title, e.title_alt, e.summary, e.description, e.organizer, e.organizer_url, e.mode, e.city, e.city_en,
    e.region, e.country, e.country_code, e.continent, e.venue, e.lat, e.lng, e.geo_confidence, e.start_at, e.end_at, e.start_date, e.end_date,
    e.reg_deadline, e.deadline_kind, e.reg_start_at, e.official_url, e.apply_url, e.cover_image, e.prize_raw, e.prize_cny, e.prize_currency,
    e.prize_amount, e.team_min, e.team_max, e.team_raw, e.eligibility_raw, e.fee_raw, e.fee_amount, e.fee_currency, e.fee_cny, e.fee_evidence, e.fee_per_team, e.cost, e.participants_count, e.locale, e.source_count,
    e.quality_score, e.trust_score, e.field_sources, e.field_confidence, e.last_verified_at, e.link_status, e.is_active, e.manual_override,
    e.merged_into, e.created_at, e.updated_at`;

const COLLECTIONS_SELECT = `(SELECT group_concat(category, '${SEP}') FROM event_categories ec WHERE ec.event_id = e.id) AS cats,
    (SELECT group_concat(key, '${SEP}') FROM event_eligibility ee WHERE ee.event_id = e.id) AS eligs,
    (SELECT group_concat(tag, '${SEP}') FROM event_tags et WHERE et.event_id = e.id) AS tags`;

function loadCandidates(db: DatabaseSync, query: SearchQuery, now: Date): { loaded: Loaded[]; degraded: boolean } {
  const fts = query.q ? buildFtsQuery(query.q) : null;
  let rows: RawRow[];
  let degraded = false;
  if (fts) {
    try {
      rows = db
        .prepare(
          `SELECT ${EVENT_SELECT}, ${COLLECTIONS_SELECT}, f.rank AS fts_rank
           FROM events_fts f JOIN events e ON e.id = f.rowid
           WHERE events_fts MATCH ? AND e.is_active = 1 AND e.merged_into IS NULL
           LIMIT 6000`,
        )
        .all(fts) as unknown as RawRow[];
    } catch {
      degraded = true;
      rows = likeFallback(db, query.q);
    }
  } else {
    rows = db
      .prepare(`SELECT ${EVENT_SELECT}, ${COLLECTIONS_SELECT}, NULL AS fts_rank FROM events e WHERE e.is_active = 1 AND e.merged_into IS NULL LIMIT 6000`)
      .all() as unknown as RawRow[];
  }
  return { loaded: rows.map((r) => toLoaded(r, now)), degraded };
}

function likeFallback(db: DatabaseSync, q: string): RawRow[] {
  const like = `%${q.replace(/[%_]/g, " ")}%`;
  return db
    .prepare(
      `SELECT ${EVENT_SELECT}, ${COLLECTIONS_SELECT}, NULL AS fts_rank
       FROM events e
       WHERE e.is_active = 1 AND e.merged_into IS NULL
         AND (e.title LIKE ? OR e.title_alt LIKE ? OR e.summary LIKE ? OR e.organizer LIKE ? OR e.city LIKE ? OR e.city_en LIKE ? OR e.description LIKE ?)
       LIMIT 6000`,
    )
    .all(like, like, like, like, like, like, like) as unknown as RawRow[];
}

function toLoaded(r: RawRow, now: Date): Loaded {
  const st = computeStatus(
    { start_at: r.start_at, end_at: r.end_at, start_date: r.start_date, end_date: r.end_date, reg_deadline: r.reg_deadline, reg_start_at: r.reg_start_at },
    now,
  );
  const view: EventView = {
    ...r,
    description: r.description ? r.description.slice(0, 600) : null,
    status: st.status,
    days_left: st.daysLeft,
    deadline_at: st.deadlineAt,
    categories: r.cats ? r.cats.split(SEP) : [],
    eligibility: r.eligs ? r.eligs.split(SEP) : [],
    tags: r.tags ? r.tags.split(SEP) : [],
    sources: [],
  };
  return { view, bm25: r.fts_rank };
}

// ---------------------------------------------------------------------------
// Filtering + ranking
// ---------------------------------------------------------------------------

type FacetDim = "categories" | "modes" | "eligibility" | "prizeMin" | "from" | "to" | "sources" | "fee" | "continents" | "countries" | "cities" | "statuses";

function matchDim(v: EventView, q: SearchQuery, dim: FacetDim): boolean {
  switch (dim) {
    case "categories":
      return q.categories.length === 0 || v.categories.some((c) => q.categories.includes(c));
    case "modes":
      return q.modes.length === 0 || q.modes.includes(v.mode);
    case "eligibility":
      return q.eligibility.length === 0 || v.eligibility.some((e) => q.eligibility.includes(e));
    case "prizeMin":
      if (q.prizeMin === null) return true;
      if (q.prizeMin === 0) return v.prize_cny !== null && v.prize_cny > 0;
      return v.prize_cny !== null && v.prize_cny >= q.prizeMin;
    case "from":
      return !q.from || (!!v.start_date && v.start_date >= q.from);
    case "to":
      return !q.to || (!!v.start_date && v.start_date <= q.to);
    case "sources":
      return q.sources.length === 0 || v.sources.some((s) => q.sources.includes(s));
    case "fee":
      if (!q.fee) return true;
      if (q.fee === "free") return v.cost === "free";
      if (q.fee === "paid") return v.cost === "paid";
      return v.cost === "paid" && v.fee_amount !== null;
    case "continents":
      // Selecting "online" as a continent matches events that are online-only (no physical location).
      return q.continents.length === 0 || (v.continent !== null && q.continents.includes(v.continent)) || (q.continents.includes("online") && v.mode === "online");
    case "countries":
      return q.countries.length === 0 || (v.country_code !== null && q.countries.includes(v.country_code));
    case "cities":
      return q.cities.length === 0 || (v.city !== null && q.cities.includes(v.city));
    case "statuses": {
      if (q.statuses.length === 0) return true;
      const st = v.status as Status;
      // Selecting "open" also includes the "closing soon" subset, matching matchesTime().
      return q.statuses.includes(st) || (q.statuses.includes("open") && st === "closing_soon");
    }
  }
}

const ALL_DIMS: FacetDim[] = ["categories", "modes", "eligibility", "prizeMin", "from", "to", "sources", "fee", "continents", "countries", "cities", "statuses"];

function matchFacets(v: EventView, q: SearchQuery, skip: FacetDim | null = null): boolean {
  for (const d of ALL_DIMS) {
    if (d === skip) continue;
    if (!matchDim(v, q, d)) return false;
  }
  return true;
}

function matchesTime(v: EventView, q: SearchQuery, now: Date): boolean {
  if (q.scope === "live" && q.statuses.length === 0) {
    // Default live view excludes finished events; an explicit status filter (e.g. 已结束) overrides this.
    if (v.status === "ended" || v.status === "closed") return false;
  } else if (q.scope === "ended" && q.statuses.length === 0) {
    if (v.status !== "ended") return false;
  }
  if (q.closingIn !== null) {
    if (v.status === "ended" || v.status === "closed" || v.status === "ongoing") return false;
    const dl = deadlineMs(v);
    if (dl === null) return false;
    const days = Math.ceil((dl - now.getTime()) / 86_400_000);
    if (days < 0 || days > q.closingIn) return false;
  }
  return true;
}

function deadlineMs(v: EventView): number | null {
  const iso = v.reg_deadline ?? v.start_at ?? (v.start_date ? `${v.start_date}T00:00:00Z` : null);
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function textScore(v: EventView, q: SearchQuery, bm25: number | null): number {
  const terms = q.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return 0;
  const title = `${v.title} ${v.title_alt ?? ""}`.toLowerCase();
  const summary = (v.summary ?? "").toLowerCase();
  const org = (v.organizer ?? "").toLowerCase();
  const city = `${v.city ?? ""} ${v.city_en ?? ""} ${v.country ?? ""} ${v.venue ?? ""}`.toLowerCase();
  const tagText = v.tags.join(" ").toLowerCase();
  // Each term is scored independently; a term found only in a far-away corner of the
  // description (e.g. an unrelated "Web3" mention in a broad event blurb) should not
  // let an event outrank one whose title actually matches.
  const weights = { title: 6, org: 2.5, city: 2.5, tags: 1.5, summary: 0.8 };
  let total = 0;
  for (const t of terms) {
    let best = 0;
    if (title.includes(t)) best = Math.max(best, weights.title);
    if (org.includes(t)) best = Math.max(best, weights.org);
    if (city.includes(t)) best = Math.max(best, weights.city);
    if (tagText.includes(t)) best = Math.max(best, weights.tags);
    if (summary.includes(t)) best = Math.max(best, weights.summary);
    // A title hit on ANY term outranks body-only hits; sum across terms with title dominance.
    total += best;
  }
  const titleAll = terms.every((t) => title.includes(t));
  const titleAny = terms.some((t) => title.includes(t));
  if (titleAll) total *= 1.5;
  else if (titleAny) total *= 1.2;
  // bm25 is lower = better (negative); blend it in as a small bonus only when FTS matched.
  const bm = bm25 !== null ? Math.max(0, 1 / (1 + Math.abs(bm25) / 6)) : 0;
  return total + bm * 1.2;
}

function statusWeight(s: string): number {
  switch (s) {
    case "closing_soon": return 1.0;
    case "open": return 0.85;
    case "upcoming": return 0.6;
    case "ongoing": return 0.5;
    case "closed": return 0.15;
    case "ended": return 0.05;
    default: return 0.3;
  }
}

/** Urgency in [0,1]: high when the deadline is days away, low when it is far off or unknown. */
function urgencyWeight(v: EventView): number {
  if (v.days_left === null || v.status === "ongoing" || v.status === "ended" || v.status === "closed") return 0.15;
  const d = v.days_left;
  if (d < 0) return 0;
  if (d <= 3) return 1;
  if (d <= 7) return 0.9;
  if (d <= 14) return 0.75;
  if (d <= 30) return 0.55;
  if (d <= 60) return 0.35;
  return 0.2;
}

function baseScore(l: Loaded): number {
  const v = l.view;
  const quality = (v.quality_score ?? 0) / 100;
  const trust = v.trust_score ?? 0.5;
  return 0.34 * statusWeight(v.status) + 0.2 * urgencyWeight(v) + 0.28 * quality + 0.1 * trust + 0.08 * Math.min(1, v.source_count / 3);
}

function relevanceScore(l: Loaded, q: SearchQuery): number {
  const base = baseScore(l);
  if (!q.q) return base;
  // When searching, text relevance dominates and the base score breaks ties.
  return textScore(l.view, q, l.bm25) + base * 2.2;
}

function sortAsc(l: Loaded, sort: SortKey, q: SearchQuery): number {
  const v = l.view;
  switch (sort) {
    case "deadline": {
      const t = deadlineMs(v);
      return t === null ? Number.MAX_SAFE_INTEGER : t;
    }
    case "soon": {
      const t = v.start_date ? Date.parse(v.start_date) : NaN;
      return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
    }
    case "prize":
      return -(v.prize_cny ?? -1);
    case "newest":
      return -Date.parse(v.created_at);
    case "quality":
      return -((v.quality_score ?? 0) * 10 + (v.trust_score ?? 0));
    case "relevance":
    default:
      return -relevanceScore(l, q);
  }
}

// ---------------------------------------------------------------------------
// Facets
// ---------------------------------------------------------------------------

export interface FacetBucket {
  key: string;
  label: string;
  count: number;
  extra?: string;
}

export interface Facets {
  categories: FacetBucket[];
  modes: FacetBucket[];
  statuses: FacetBucket[];
  continents: FacetBucket[];
  countries: FacetBucket[];
  cities: FacetBucket[];
  eligibility: FacetBucket[];
  sources: FacetBucket[];
  prize: FacetBucket[];
  closing: FacetBucket[];
  /** Number of events in the current result set that are explicitly free to join. */
  freeCount: number;
  /** Disjunctive registration-fee facet counts. */
  fee: { key: FeeFilter; label: string; count: number }[];
}

const PRIZE_BUCKETS: { key: string; value: number; label: string }[] = [
  { key: "any", value: 0, label: "有现金奖金" },
  { key: "10k", value: 10_000, label: "≥ ¥1 万" },
  { key: "50k", value: 50_000, label: "≥ ¥5 万" },
  { key: "100k", value: 100_000, label: "≥ ¥10 万" },
  { key: "500k", value: 500_000, label: "≥ ¥50 万" },
];

const CLOSING_BUCKETS: { key: string; value: number; label: string }[] = [
  { key: "3", value: 3, label: "3 天内截止" },
  { key: "7", value: 7, label: "7 天内截止" },
  { key: "14", value: 14, label: "14 天内截止" },
  { key: "30", value: 30, label: "30 天内截止" },
];

function countBy(items: EventView[], keyFn: (v: EventView) => string[] | string | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of items) {
    const k = keyFn(v);
    if (!k) continue;
    if (Array.isArray(k)) {
      for (const x of new Set(k)) m.set(x, (m.get(x) ?? 0) + 1);
    } else {
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  return m;
}

const MODE_ZH: Record<string, string> = { online: "线上", offline: "线下", hybrid: "线上 + 线下", unknown: "未说明" };
const CONTINENT_ZH: Record<string, string> = {
  asia: "亚洲", europe: "欧洲", "north-america": "北美洲", "south-america": "南美洲",
  africa: "非洲", oceania: "大洋洲", online: "线上",
};
const STATUS_FACETS: { key: Status; label: string }[] = [
  { key: "open", label: "报名中" },
  { key: "closing_soon", label: "即将截止" },
  { key: "upcoming", label: "即将开放" },
  { key: "ongoing", label: "进行中" },
  { key: "ended", label: "已结束" },
];
const ELIG_FACETS: [string, string][] = [
  ["students", "在校学生"], ["professionals", "职场人士"], ["open", "不限身份"], ["high_school", "高中生"], ["diversity", "多元友好"],
];

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export interface SearchResult {
  items: EventView[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  facets: Facets;
  tookMs: number;
  /** Actionable events across the whole index (all sources, regardless of query). */
  liveTotal: number;
  degraded: boolean;
  /** Echoes back the scope that was applied (so pages can label the header). */
  scope: SearchQuery["scope"];
}

export function searchEvents(db: DatabaseSync, query: SearchQuery, now: Date = new Date()): SearchResult {
  const t0 = performance.now();
  const { loaded, degraded } = loadCandidates(db, query, now);

  // Source list per event (needed by the source facet and the "source" filter).
  const sourceMap = loadEventSourcesMap(db, loaded.map((l) => l.view.id));
  for (const l of loaded) {
    l.view.sources = sourceMap.get(l.view.id) ?? [];
  }

  const liveTotal = loaded.filter((l) => isLiveStatus(l.view.status as Status) && (l.view.status as Status) !== "closed").length;

  const timeOk = loaded.filter((l) => matchesTime(l.view, query, now));
  const final = timeOk.filter((l) => matchFacets(l.view, query, null));

  // Disjunctive facets: count over everything except the facet's own dimension.
  const exceptViews = (dim: FacetDim): EventView[] =>
    timeOk.filter((l) => matchFacets(l.view, query, dim)).map((l) => l.view);

  const catCounts = countBy(exceptViews("categories"), (v) => v.categories);
  const modeCounts = countBy(exceptViews("modes"), (v) => v.mode);
  const eligCounts = countBy(exceptViews("eligibility"), (v) => v.eligibility);
  const sourceCounts = countBy(exceptViews("sources"), (v) => v.sources);

  const names = sourceNames(db);
  const sourceBuckets: FacetBucket[] = [...sourceCounts.entries()]
    .map(([key, count]) => ({ key, label: names.get(key) ?? key, count }))
    .sort((a, b) => b.count - a.count);

  // Status buckets without the status filter itself (so users can switch between 报名中 / 已结束).
  const statusBase = loaded.filter((l) => {
    if (query.scope === "ended") return l.view.status === "ended";
    if (query.scope === "live") return l.view.status !== "ended" && l.view.status !== "closed";
    return true;
  });
  const statusCounts = countBy(
    statusBase.filter((l) => matchFacets(l.view, query, "statuses") && closingOk(l.view, query, now)).map((l) => l.view),
    (v) => v.status,
  );

  // Geo facets are disjunctive per level: continent counts ignore the continent filter,
  // country counts ignore the country filter, city counts ignore the city filter.
  const geoBaseAll = timeOk.filter((l) => matchFacets(l.view, query, null));
  const continentCounts = countBy(timeOk.filter((l) => matchFacets(l.view, query, "continents")).map((l) => l.view), (v) => v.continent);
  const countryCounts = countBy(timeOk.filter((l) => matchFacets(l.view, query, "countries")).map((l) => l.view), (v) => v.country_code);
  const cityCounts = countBy(timeOk.filter((l) => matchFacets(l.view, query, "cities")).map((l) => l.view), (v) => v.city);
  void geoBaseAll;

  const prizeBase = timeOk.filter((l) => matchFacets(l.view, query, "prizeMin"));
  const finalViews = final.map((l) => l.view);

  const facets: Facets = {
    categories: CATEGORIES.map((c) => ({ key: c.slug, label: c.zh, count: catCounts.get(c.slug) ?? 0, extra: c.color })).filter(
      (b, i) => b.count > 0 || query.categories.includes(b.key) || i < 4,
    ),
    modes: (["online", "offline", "hybrid", "unknown"] as Mode[])
      .map((m) => ({ key: m, label: MODE_ZH[m], count: modeCounts.get(m) ?? 0 }))
      .filter((b) => b.count > 0 || query.modes.includes(b.key as Mode)),
    statuses: STATUS_FACETS.map((s) => ({ key: s.key, label: s.label, count: statusCounts.get(s.key) ?? 0 })).filter(
      (b) => b.count > 0 || query.statuses.includes(b.key as Status),
    ),
    continents: [...continentCounts.entries()].map(([key, count]) => ({ key, label: CONTINENT_ZH[key] ?? key, count })).sort((a, b) => b.count - a.count),
    countries: [...countryCounts.entries()]
      .map(([key, count]) => ({ key, label: countryByCode(key)?.zh ?? key, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 24),
    cities: [...cityCounts.entries()].map(([key, count]) => ({ key, label: key, count })).sort((a, b) => b.count - a.count).slice(0, 30),
    eligibility: ELIG_FACETS.map(([key, label]) => ({ key, label, count: eligCounts.get(key) ?? 0 })).filter((b) => b.count > 0 || query.eligibility.includes(b.key)),
    sources: sourceBuckets,
    prize: PRIZE_BUCKETS.map((b) => ({
      key: b.key,
      value: b.value,
      label: b.label,
      count: prizeBase.filter((l) => (b.value === 0 ? (l.view.prize_cny ?? 0) > 0 : (l.view.prize_cny ?? 0) >= b.value)).length,
    })).filter((b) => b.count > 0 || (query.prizeMin !== null && b.value === query.prizeMin)),
    closing: CLOSING_BUCKETS.map((b) => ({
      key: b.key,
      value: b.value,
      label: b.label,
      count: finalViews.filter((v) => withinClosing(v, b.value, now)).length,
    })).filter((b) => b.count > 0 || query.closingIn === b.value),
    freeCount: timeOk.filter((l) => matchFacets(l.view, { ...query, freeOnly: false }, null) && l.view.cost === "free").length,
    fee: (["free", "paid", "amount"] as FeeFilter[])
      .map((key) => {
        const views = timeOk.filter((l) => matchFacets(l.view, { ...query, fee: null }, "fee")).map((l) => l.view);
        const count =
          key === "free" ? views.filter((v) => v.cost === "free").length
          : key === "paid" ? views.filter((v) => v.cost === "paid").length
          : views.filter((v) => v.cost === "paid" && v.fee_amount !== null).length;
        return { key, label: FEE_FILTER_LABELS[key], count };
      })
      .filter((b) => b.count > 0 || query.fee === b.key),
  };

  // Sort
  const comparator = (a: Loaded, b: Loaded): number => {
    if (query.sort === "relevance") {
      const d = sortAsc(a, "relevance", query) - sortAsc(b, "relevance", query);
      if (Math.abs(d) > 1e-9) return d;
      const u = sortAsc(a, "deadline", query) - sortAsc(b, "deadline", query);
      if (u !== 0) return u;
      return b.view.source_count - a.view.source_count || b.view.id - a.view.id;
    }
    const d = sortAsc(a, query.sort, query) - sortAsc(b, query.sort, query);
    if (d !== 0) return d;
    return (b.view.quality_score ?? 0) - (a.view.quality_score ?? 0) || b.view.id - a.view.id;
  };
  const sorted = [...final].sort(comparator);

  const total = sorted.length;
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pages);
  const start = (page - 1) * query.pageSize;
  const items = sorted.slice(start, start + query.pageSize).map((l) => l.view);

  return { items, total, page, pageSize: query.pageSize, pages, facets, tookMs: Math.round((performance.now() - t0) * 100) / 100, liveTotal, degraded, scope: query.scope };
}

/** All events matching the query (no pagination), sorted — used by the calendar and map views. */
export function searchAll(db: DatabaseSync, query: SearchQuery, now: Date = new Date()): EventView[] {
  const { loaded } = loadCandidates(db, query, now);
  const sourceMap = loadEventSourcesMap(db, loaded.map((l) => l.view.id));
  for (const l of loaded) l.view.sources = sourceMap.get(l.view.id) ?? [];
  const final = loaded.filter((l) => matchesTime(l.view, query, now) && matchFacets(l.view, query, null));
  final.sort((a, b) => {
    if (query.sort === "relevance") {
      const d = sortAsc(a, "relevance", query) - sortAsc(b, "relevance", query);
      if (Math.abs(d) > 1e-9) return d;
      const u = sortAsc(a, "deadline", query) - sortAsc(b, "deadline", query);
      if (u !== 0) return u;
      return b.view.source_count - a.view.source_count || b.view.id - a.view.id;
    }
    const d = sortAsc(a, query.sort, query) - sortAsc(b, query.sort, query);
    return d !== 0 ? d : (b.view.quality_score ?? 0) - (a.view.quality_score ?? 0) || b.view.id - a.view.id;
  });
  return final.slice(0, 1200).map((l) => l.view);
}

function closingOk(v: EventView, q: SearchQuery, now: Date): boolean {
  if (q.closingIn === null) return true;
  return withinClosing(v, q.closingIn, now);
}

function withinClosing(v: EventView, days: number, now: Date): boolean {
  if (v.status === "ended" || v.status === "closed" || v.status === "ongoing") return false;
  const dl = deadlineMs(v);
  if (dl === null) return false;
  const d = Math.ceil((dl - now.getTime()) / 86_400_000);
  return d >= 0 && d <= days;
}

function loadEventSourcesMap(db: DatabaseSync, ids: number[]): Map<number, string[]> {
  const m = new Map<number, string[]>();
  if (ids.length === 0) return m;
  const rows = db.prepare("SELECT event_id, source_id FROM event_sources WHERE is_active = 1").all() as { event_id: number; source_id: string }[];
  for (const r of rows) {
    const arr = m.get(r.event_id);
    if (arr) arr.push(r.source_id);
    else m.set(r.event_id, [r.source_id]);
  }
  return m;
}

function sourceNames(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare("SELECT id, name FROM sources").all() as { id: string; name: string }[];
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ---------------------------------------------------------------------------
// Detail helpers
// ---------------------------------------------------------------------------

/** A single source's own view of the event: used to show "各来源字段对比". */
export interface SourceRecordView {
  sourceId: string;
  sourceName: string;
  trustWeight: number;
  externalId: string;
  sourceUrl: string;
  applyUrl: string | null;
  title: string;
  startDate: string | null;
  endDate: string | null;
  regDeadline: string | null;
  mode: string;
  city: string | null;
  country: string | null;
  prizeRaw: string | null;
  prizeCny: number | null;
  organizer: string | null;
  locale: string;
  confidence: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string;
  verifiedAt: string | null;
}

export interface EventDetailView extends EventView {
  sourceRecords: SourceRecordView[];
  fieldSources: Record<string, string>;
  fieldConfidence: Record<string, number>;
}

function rowToView(r: RawRow, now: Date): EventView {
  const st = computeStatus(
    { start_at: r.start_at, end_at: r.end_at, start_date: r.start_date, end_date: r.end_date, reg_deadline: r.reg_deadline, reg_start_at: r.reg_start_at },
    now,
  );
  return {
    ...r,
    status: st.status,
    days_left: st.daysLeft,
    deadline_at: st.deadlineAt,
    categories: r.cats ? r.cats.split(SEP) : [],
    eligibility: r.eligs ? r.eligs.split(SEP) : [],
    tags: r.tags ? r.tags.split(SEP) : [],
    sources: [],
  };
}

export function getEventBySlug(db: DatabaseSync, slug: string): EventView | null {
  const r = db.prepare(`SELECT ${EVENT_SELECT}, ${COLLECTIONS_SELECT}, NULL AS fts_rank FROM events e WHERE e.slug = ?`).get(slug) as unknown as RawRow | undefined;
  if (!r) return null;
  const v = rowToView(r, new Date());
  v.sources = (db.prepare("SELECT source_id FROM event_sources WHERE event_id = ? AND is_active = 1").all(r.id) as { source_id: string }[]).map((x) => x.source_id);
  return v;
}

export function getEventDetail(db: DatabaseSync, slug: string): EventDetailView | null {
  const v = getEventBySlug(db, slug);
  if (!v) return null;
  const rows = db
    .prepare(
      `SELECT es.source_id, s.name AS source_name, s.trust_weight, es.external_id, es.source_url, es.apply_url,
              es.title, es.extracted_json, es.first_seen_at, es.last_seen_at, es.last_changed_at, es.confidence, es.verified_at
       FROM event_sources es JOIN sources s ON s.id = es.source_id
       WHERE es.event_id = ? AND es.is_active = 1
       ORDER BY s.trust_weight DESC`,
    )
    .all(v.id) as {
      source_id: string; source_name: string; trust_weight: number; external_id: string; source_url: string;
      apply_url: string | null; title: string; extracted_json: string; first_seen_at: string; last_seen_at: string; last_changed_at: string;
      confidence: number | null; verified_at: string | null;
    }[];
  const parse = <T,>(s: string | undefined | null): T => {
    try {
      return JSON.parse(s ?? "{}") as T;
    } catch {
      return {} as T;
    }
  };
  return {
    ...v,
    sourceRecords: rows.map((r) => {
      const rec = parse<Partial<import("./types").NormalizedRecord>>(r.extracted_json);
      return {
        sourceId: r.source_id, sourceName: r.source_name, trustWeight: r.trust_weight, externalId: r.external_id,
        sourceUrl: r.source_url, applyUrl: r.apply_url, title: r.title,
        startDate: rec.startDate ?? null, endDate: rec.endDate ?? null, regDeadline: rec.regDeadline ?? null,
        mode: rec.mode ?? "unknown", city: rec.cityZh ?? rec.cityEn ?? null, country: rec.country ?? null,
        prizeRaw: rec.prizeRaw ?? null, prizeCny: rec.prizeCny ?? null, organizer: rec.organizer ?? null, locale: rec.locale ?? "en",
        firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at, lastChangedAt: r.last_changed_at,
        confidence: r.confidence, verifiedAt: r.verified_at,
      };
    }),
    fieldSources: parse<Record<string, string>>(v.field_sources),
    fieldConfidence: parse<Record<string, number>>(v.field_confidence),
  };
}

export function resolveMergedSlug(db: DatabaseSync, slug: string): string | null {
  const row = db
    .prepare(
      `SELECT CASE WHEN e.merged_into IS NOT NULL THEN (SELECT slug FROM events WHERE id = e.merged_into) ELSE NULL END AS target
       FROM events e WHERE e.slug = ?`,
    )
    .get(slug) as { target: string | null } | undefined;
  return row?.target ?? null;
}

/** Similar live events (same categories, overlapping window) for the detail page. */
export function relatedEvents(db: DatabaseSync, ev: EventView, limit = 4): EventView[] {
  if (ev.categories.length === 0) return [];
  const placeholders = ev.categories.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT ${EVENT_SELECT}, ${COLLECTIONS_SELECT}, NULL AS fts_rank
       FROM events e
       WHERE e.is_active = 1 AND e.merged_into IS NULL AND e.id != ?
         AND e.id IN (SELECT event_id FROM event_categories WHERE category IN (${placeholders}))`,
    )
    .all(ev.id, ...ev.categories) as unknown as RawRow[];
  const now = new Date();
  return rows
    .map((r) => rowToView(r, now))
    .filter((v) => v.status !== "ended" && v.status !== "closed")
    .map((v) => {
      const shared = v.categories.filter((c) => ev.categories.includes(c)).length;
      return { v, shared };
    })
    .sort((a, b) => b.shared - a.shared || (b.v.quality_score ?? 0) - (a.v.quality_score ?? 0))
    .slice(0, limit)
    .map((x) => x.v);
}

// ---------------------------------------------------------------------------
// Header stats + facets over the full live corpus
// ---------------------------------------------------------------------------

export interface IndexStats {
  total: number;
  live: number;
  closing7: number;
  zh: number;
  sources: number;
  lastVerified: string | null;
  lastIngestAt: string | null;
  cities: number;
  countries: number;
  categories: FacetBucket[];
  topCities: FacetBucket[];
  topCountries: FacetBucket[];
  modes: FacetBucket[];
}

export function getIndexStats(db: DatabaseSync, now: Date = new Date()): IndexStats {
  const rows = db
    .prepare(`SELECT e.id, e.mode, e.city, e.city_en, e.country_code, e.continent, e.start_date, e.end_date, e.start_at, e.end_at, e.reg_deadline, e.reg_start_at, e.locale, e.last_verified_at FROM events e WHERE e.is_active = 1 AND e.merged_into IS NULL`)
    .all() as { id: number; mode: string; city: string | null; city_en: string | null; country_code: string | null; continent: string | null; start_date: string | null; end_date: string | null; start_at: string | null; end_at: string | null; reg_deadline: string | null; reg_start_at: string | null; locale: string; last_verified_at: string | null }[];
  let live = 0;
  let closing7 = 0;
  let zh = 0;
  let lastVerified: string | null = null;
  const modes: Record<string, number> = {};
  const cities = new Map<string, number>();
  const countries = new Map<string, number>();
  for (const r of rows) {
    const st = computeStatus(r, now);
    if (r.locale === "zh") zh++;
    if (r.last_verified_at && (!lastVerified || r.last_verified_at > lastVerified)) lastVerified = r.last_verified_at;
    if (st.status === "ended" || st.status === "closed") continue;
    live++;
    modes[r.mode] = (modes[r.mode] ?? 0) + 1;
    if (st.status !== "ongoing") {
      const dl = r.reg_deadline ?? r.start_at ?? (r.start_date ? `${r.start_date}T00:00:00Z` : null);
      if (dl) {
        const d = Math.ceil((Date.parse(dl) - now.getTime()) / 86_400_000);
        if (d >= 0 && d <= 7) closing7++;
      }
    }
    if (r.city) cities.set(r.city, (cities.get(r.city) ?? 0) + 1);
    if (r.country_code) countries.set(r.country_code, (countries.get(r.country_code) ?? 0) + 1);
  }
  const catRows = db
    .prepare(
      `SELECT ec.category, COUNT(*) AS n FROM event_categories ec JOIN events e ON e.id = ec.event_id AND e.is_active = 1 AND e.merged_into IS NULL GROUP BY ec.category`,
    )
    .all() as { category: string; n: number }[];
  const catMap = new Map(catRows.map((r) => [r.category, r.n]));
  const run = db.prepare("SELECT finished_at, started_at FROM runs WHERE kind = 'ingest' AND status != 'running' ORDER BY id DESC LIMIT 1").get() as { finished_at: string | null; started_at: string } | undefined;
  const sourceCount = (db.prepare("SELECT COUNT(*) AS n FROM sources WHERE enabled = 1").get() as { n: number }).n;

  const sortedCities = [...cities.entries()].sort((a, b) => b[1] - a[1]);
  return {
    total: rows.length,
    live,
    closing7,
    zh,
    sources: sourceCount,
    lastVerified,
    lastIngestAt: run ? run.finished_at ?? run.started_at : null,
    cities: cities.size,
    countries: countries.size,
    categories: CATEGORIES.map((c) => ({ key: c.slug, label: c.zh, count: catMap.get(c.slug) ?? 0, extra: c.color })).sort((a, b) => b.count - a.count),
    topCities: sortedCities.slice(0, 14).map(([key, count]) => ({ key, label: key, count })),
    topCountries: [...countries.entries()].map(([key, count]) => ({ key, label: countryByCode(key)?.zh ?? key, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    modes: (["online", "offline", "hybrid", "unknown"] as Mode[]).map((m) => ({ key: m, label: MODE_ZH[m], count: modes[m] ?? 0 })).filter((x) => x.count > 0),
  };
}

export const CATEGORY_LIST = CATEGORIES;
export type { EventView };

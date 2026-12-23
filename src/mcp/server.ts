#!/usr/bin/env node
/**
 * HackDex MCP server (Model Context Protocol, stdio transport).
 *
 *   npx tsx src/mcp/server.ts
 *   npx tsx src/mcp/server.ts --db ./data/hackdex.db
 *   HACKDEX_DB=/path/to/hackdex.db npx tsx src/mcp/server.ts
 *
 * Reads the SQLite index directly through the same search layer the website uses
 * (src/lib/search.ts) — no Next.js imports, no HTTP hop. Only MCP protocol messages are
 * written to stdout; diagnostics go to stderr.
 */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { getDb } from "../lib/db";
import { DEFAULT_QUERY, getEventDetail, getIndexStats, resolveMergedSlug, searchAll, searchEvents, type SearchQuery, type SortKey } from "../lib/search";
import { CATEGORIES, categoryLabel } from "../lib/taxonomy";
import { isLiveStatus } from "../lib/status";
import type { EventView } from "../lib/types";

const SERVER_NAME = "hackdex";
const SERVER_VERSION = "1.0.0";
const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug);
const MODES = ["online", "offline", "hybrid"] as const;
const SORTS: SortKey[] = ["relevance", "deadline", "soon", "prize", "newest", "quality"];

// ---------------------------------------------------------------------------
// DB path resolution
// ---------------------------------------------------------------------------

function parseDbArg(argv: string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--db" || a === "-d") return argv[i + 1] ?? null;
    if (a.startsWith("--db=")) return a.slice("--db=".length);
  }
  return null;
}

const argDb = parseDbArg(process.argv.slice(2));
const dbFile = path.resolve(argDb ?? process.env.HACKDEX_DB ?? path.join(process.cwd(), "data", "hackdex.db"));
process.env.HACKDEX_DB = dbFile;

let cachedDb: DatabaseSync | null = null;

function dbExists(): boolean {
  try {
    return fs.existsSync(dbFile);
  } catch {
    return false;
  }
}

function getDatabase(): DatabaseSync {
  if (!dbExists()) {
    throw new Error(`HackDex database not found at ${dbFile}. Run \`npm run ingest:all\` first, or pass --db <path>.`);
  }
  if (!cachedDb) cachedDb = getDb();
  return cachedDb;
}

// ---------------------------------------------------------------------------
// Argument coercion helpers
// ---------------------------------------------------------------------------

type Args = Record<string, unknown>;

function str(args: Args, key: string): string | undefined {
  const v = args[key];
  if (typeof v === "string") {
    const s = v.trim();
    return s ? s : undefined;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function num(args: Args, key: string, min: number, max: number, fallback: number): number {
  const v = args[key];
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function optNum(args: Args, key: string): number | null {
  const v = args[key];
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function oneOf<T extends string>(args: Args, key: string, allowed: readonly T[]): T | undefined {
  const s = str(args, key);
  if (!s) return undefined;
  const lower = s.toLowerCase();
  return (allowed as readonly string[]).includes(lower) ? (lower as T) : undefined;
}

// ---------------------------------------------------------------------------
// Mapping helpers
// ---------------------------------------------------------------------------

interface McpEvent {
  id: number;
  slug: string;
  title: string;
  summary: string | null;
  organizer: string | null;
  status: string;
  days_left: number | null;
  mode: string;
  city: string | null;
  country_code: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  prize_raw: string | null;
  prize_cny: number | null;
  fee: { cost: string; amount: number | null; currency: string | null; cny: number | null; per_team: boolean } | null;
  categories: string[];
  categories_label: string[];
  eligibility: string[];
  tags: string[];
  official_url: string | null;
  apply_url: string | null;
  sources: string[];
  source_count: number;
  quality_score: number | null;
  url: string;
}

function toMcpEvent(e: EventView): McpEvent {
  const feeKnown = e.cost !== "unknown" || e.fee_amount !== null;
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    summary: e.summary,
    organizer: e.organizer,
    status: e.status,
    days_left: e.days_left,
    mode: e.mode,
    city: e.city,
    country_code: e.country_code,
    start_date: e.start_date,
    end_date: e.end_date,
    reg_deadline: e.reg_deadline,
    prize_raw: e.prize_raw,
    prize_cny: e.prize_cny,
    fee: feeKnown ? { cost: e.cost, amount: e.fee_amount, currency: e.fee_currency, cny: e.fee_cny, per_team: e.fee_per_team === 1 } : null,
    categories: e.categories,
    categories_label: e.categories.map((c) => categoryLabel(c).en),
    eligibility: e.eligibility,
    tags: e.tags,
    official_url: e.official_url,
    apply_url: e.apply_url,
    sources: e.sources,
    source_count: e.source_count,
    quality_score: e.quality_score,
    url: `/events/${e.slug}`,
  };
}

/** Match a user-supplied city against either the stored zh name or the English name. */
function resolveCityValues(db: DatabaseSync, city: string): string[] {
  const needle = city.trim().toLowerCase();
  if (!needle) return [];
  const rows = db
    .prepare("SELECT DISTINCT city, city_en FROM events WHERE is_active = 1 AND merged_into IS NULL AND (city IS NOT NULL OR city_en IS NOT NULL)")
    .all() as { city: string | null; city_en: string | null }[];
  const out = new Set<string>();
  for (const r of rows) {
    if (r.city && r.city.toLowerCase() === needle) out.add(r.city);
    if (r.city_en && r.city_en.toLowerCase() === needle && r.city) out.add(r.city);
  }
  return [...out];
}

function closingDeadlineMs(e: Pick<EventView, "reg_deadline" | "start_date">): number | null {
  const iso = e.reg_deadline ?? (e.start_date ? `${e.start_date}T23:59:59Z` : null);
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function closingSoonEvents(db: DatabaseSync, days: number, categories: string[], modes: SearchQuery["modes"], limit: number, now: Date = new Date()): { total: number; items: EventView[] } {
  const nowMs = now.getTime();
  const query: SearchQuery = {
    ...DEFAULT_QUERY,
    categories,
    modes,
    scope: "live",
    sort: "deadline",
    page: 1,
    pageSize: 60,
  };
  const candidates = searchAll(db, query, now).filter((e) => {
    if (!isLiveStatus(e.status as Parameters<typeof isLiveStatus>[0])) return false;
    if (e.status === "ongoing" || e.status === "ended" || e.status === "closed") return false;
    const dl = closingDeadlineMs(e);
    if (dl === null) return false;
    const diff = Math.ceil((dl - nowMs) / 86_400_000);
    return diff >= 0 && diff <= days;
  });
  candidates.sort((a, b) => {
    const da = closingDeadlineMs(a) ?? Number.MAX_SAFE_INTEGER;
    const dbMs = closingDeadlineMs(b) ?? Number.MAX_SAFE_INTEGER;
    if (da !== dbMs) return da - dbMs;
    return (b.quality_score ?? 0) - (a.quality_score ?? 0) || a.id - b.id;
  });
  return { total: candidates.length, items: candidates.slice(0, limit) };
}

function trimText(s: string | null | undefined, max: number): string | null {
  if (!s) return null;
  const clean = s.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS = [
  {
    name: "search_hackathons",
    title: "Search hackathons",
    description:
      "Search the HackDex index of hackathons (multi-source, de-duplicated, live status computed in real time). Returns up to 50 events with dates, registration deadline, mode, city, prize, registration fee, status, sources and site URL. Defaults to live events (registration open / closing soon / upcoming / ongoing).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text query, e.g. 'AI agent', 'web3', '黑客松'. CJK-aware." },
        category: { type: "string", enum: CATEGORY_SLUGS, description: "Single category slug (ai, web3, fintech, health, gaming, education, devtools, social, enterprise, data, security, hardware, design)." },
        mode: { type: "string", enum: [...MODES], description: "online, offline or hybrid." },
        closing_within_days: { type: "integer", minimum: 0, maximum: 365, description: "Only events whose registration deadline is within this many days." },
        city: { type: "string", description: "City name (Chinese or English, e.g. '上海' or 'Shanghai')." },
        country_code: { type: "string", description: "ISO 3166-1 alpha-2 country code, e.g. CN, US, IN." },
        fee: { type: "string", enum: ["free", "paid"], description: "Registration fee: 'free' = no fee, 'paid' = requires a registration fee." },
        prize_min_cny: { type: "number", minimum: 0, description: "Minimum prize pool in CNY (use 0 for 'has a cash prize')." },
        sort: { type: "string", enum: SORTS, description: "relevance (default), deadline, soon, prize, newest, quality." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "Number of results (default 10, max 50)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_hackathon",
    title: "Get hackathon detail",
    description: "Fetch the full canonical record for one hackathon by slug: summary, trimmed description, dates and registration deadline, eligibility, registration fee breakdown, prize, official/apply links, per-source records and field provenance.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Event slug as returned in the `slug` / `url` field of search results (e.g. 'hackthefuture')." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
  },
  {
    name: "closing_soon",
    title: "Closing soon",
    description: "List live hackathons whose deadline (registration deadline, or end of start date when no deadline is stated) falls within the next N days, sorted by deadline ascending.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "integer", minimum: 1, maximum: 90, default: 14, description: "Window in days (default 14, max 90)." },
        category: { type: "string", enum: CATEGORY_SLUGS, description: "Optional category slug." },
        mode: { type: "string", enum: [...MODES], description: "Optional mode filter." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50, description: "Max results (default 50, max 100)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_sources",
    title: "List data sources",
    description: "List the source registry HackDex ingests from: id, name, trust weight, last ingest status, last record count and number of active records currently linked to canonical events.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "stats",
    title: "Index statistics",
    description: "Summary of the HackDex index: canonical events, live events, events closing within 7 days, source count, last verification and ingest times, top categories, cities, countries and modes.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

function ok(payload: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, error: message }) }] };
}

function toolSearchHackathons(args: Args): CallToolResult {
  const db = getDatabase();
  const query: SearchQuery = {
    ...DEFAULT_QUERY,
    q: (str(args, "query") ?? "").slice(0, 120),
    categories: [],
    modes: [],
    cities: [],
    countries: [],
    sort: "relevance",
    page: 1,
  };
  const category = oneOf(args, "category", CATEGORY_SLUGS);
  if (category) query.categories = [category];
  const mode = oneOf(args, "mode", MODES);
  if (mode) query.modes = [mode];
  const closing = optNum(args, "closing_within_days");
  if (closing !== null && closing >= 0) query.closingIn = Math.floor(closing);
  const city = str(args, "city");
  if (city) {
    const resolved = resolveCityValues(db, city);
    query.cities = resolved.length > 0 ? resolved : [city];
  }
  const cc = str(args, "country_code");
  if (cc) query.countries = [cc.toUpperCase()];
  const fee = oneOf(args, "fee", ["free", "paid"] as const);
  if (fee) query.fee = fee;
  const prizeMin = optNum(args, "prize_min_cny");
  if (prizeMin !== null && prizeMin >= 0) query.prizeMin = prizeMin;
  const sort = oneOf(args, "sort", SORTS);
  if (sort) query.sort = sort;
  const limit = num(args, "limit", 1, 50, 10);
  query.pageSize = limit;

  const now = new Date();
  const result = searchEvents(db, query, now);
  return ok({
    query: { query: query.q, category: query.categories, mode: query.modes, closing_within_days: query.closingIn, city: query.cities, country_code: query.countries, fee: query.fee, prize_min_cny: query.prizeMin, sort: query.sort },
    total: result.total,
    returned: result.items.length,
    page: result.page,
    pages: result.pages,
    generated_at: now.toISOString(),
    items: result.items.map(toMcpEvent),
  });
}

function toolGetHackathon(args: Args): CallToolResult {
  const db = getDatabase();
  const slug = str(args, "slug");
  if (!slug) return fail("Missing required argument: slug");
  let ev;
  try {
    ev = getEventDetail(db, slug);
  } catch (e) {
    return fail(`Could not read event: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!ev || ev.merged_into || !ev.is_active) {
    const target = resolveMergedSlug(db, slug);
    if (target) return fail(`Slug '${slug}' was merged into '${target}'. Call get_hackathon with slug '${target}'.`);
    return fail(`No hackathon found with slug '${slug}'. Use search_hackathons to find slugs.`);
  }
  const feeKnown = ev.cost !== "unknown" || ev.fee_amount !== null || ev.fee_raw !== null;
  return ok({
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    title_alt: ev.title_alt,
    summary: ev.summary,
    description: trimText(ev.description, 2000),
    organizer: ev.organizer,
    organizer_url: ev.organizer_url,
    status: ev.status,
    days_left: ev.days_left,
    deadline_at: ev.deadline_at,
    mode: ev.mode,
    city: ev.city,
    city_en: ev.city_en,
    country: ev.country,
    country_code: ev.country_code,
    venue: ev.venue,
    start_at: ev.start_at,
    end_at: ev.end_at,
    start_date: ev.start_date,
    end_date: ev.end_date,
    reg_deadline: ev.reg_deadline,
    deadline_kind: ev.deadline_kind,
    prize: { raw: ev.prize_raw, amount: ev.prize_amount, currency: ev.prize_currency, cny: ev.prize_cny },
    eligibility: { keys: ev.eligibility, raw: ev.eligibility_raw },
    team: { min: ev.team_min, max: ev.team_max, raw: ev.team_raw },
    fee: feeKnown
      ? { cost: ev.cost, amount: ev.fee_amount, currency: ev.fee_currency, cny: ev.fee_cny, per_team: ev.fee_per_team === 1, raw: ev.fee_raw, evidence: ev.fee_evidence }
      : null,
    categories: ev.categories,
    categories_label: ev.categories.map((c) => categoryLabel(c).en),
    tags: ev.tags,
    links: { official_url: ev.official_url, apply_url: ev.apply_url, cover_image: ev.cover_image },
    url: `/events/${ev.slug}`,
    quality_score: ev.quality_score,
    trust_score: ev.trust_score,
    source_count: ev.source_count,
    sources: ev.sourceRecords.map((s) => ({
      source: s.sourceId,
      name: s.sourceName,
      trust_weight: s.trustWeight,
      title: s.title,
      source_url: s.sourceUrl,
      apply_url: s.applyUrl,
      start_date: s.startDate,
      end_date: s.endDate,
      reg_deadline: s.regDeadline,
      mode: s.mode,
      city: s.city,
      prize_raw: s.prizeRaw,
      last_seen_at: s.lastSeenAt,
    })),
    field_sources: ev.fieldSources,
    field_confidence: ev.fieldConfidence,
    last_verified_at: ev.last_verified_at,
    generated_at: new Date().toISOString(),
  });
}

function toolClosingSoon(args: Args): CallToolResult {
  const db = getDatabase();
  const days = num(args, "days", 1, 90, 14);
  const limit = num(args, "limit", 1, 100, 50);
  const category = oneOf(args, "category", CATEGORY_SLUGS);
  const mode = oneOf(args, "mode", MODES);
  const now = new Date();
  const { total, items } = closingSoonEvents(db, days, category ? [category] : [], mode ? [mode] : [], limit, now);
  return ok({
    days,
    filters: { category: category ?? null, mode: mode ?? null },
    generated_at: now.toISOString(),
    total,
    returned: items.length,
    items: items.map(toMcpEvent),
  });
}

function toolListSources(): CallToolResult {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT s.id, s.name, s.kind, s.homepage, s.trust_weight, s.enabled, s.last_run_at, s.last_status, s.last_error, s.last_record_count,
              (SELECT COUNT(*) FROM event_sources es WHERE es.source_id = s.id AND es.is_active = 1) AS active_records,
              (SELECT COUNT(DISTINCT es.event_id) FROM event_sources es JOIN events e ON e.id = es.event_id WHERE es.source_id = s.id AND es.is_active = 1 AND e.is_active = 1 AND e.merged_into IS NULL) AS active_events
       FROM sources s
       ORDER BY s.trust_weight DESC, s.id ASC`,
    )
    .all() as {
    id: string; name: string; kind: string; homepage: string; trust_weight: number; enabled: number; last_run_at: string | null;
    last_status: string | null; last_error: string | null; last_record_count: number | null; active_records: number; active_events: number;
  }[];
  return ok({
    generated_at: new Date().toISOString(),
    sources: rows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      homepage: r.homepage,
      trust_weight: r.trust_weight,
      enabled: r.enabled === 1,
      last_status: r.last_status,
      last_run_at: r.last_run_at,
      last_error: r.last_error,
      last_record_count: r.last_record_count,
      record_count: r.active_events,
      active_records: r.active_records,
    })),
  });
}

function toolStats(): CallToolResult {
  const db = getDatabase();
  const now = new Date();
  const s = getIndexStats(db, now);
  return ok({
    generated_at: now.toISOString(),
    total: s.total,
    live: s.live,
    closing_within_7_days: s.closing7,
    chinese_locale: s.zh,
    sources: s.sources,
    cities: s.cities,
    countries: s.countries,
    last_verified_at: s.lastVerified,
    last_ingest_at: s.lastIngestAt,
    categories: s.categories.map((c) => ({ slug: c.key, label: c.label, count: c.count })),
    top_cities: s.topCities.map((c) => ({ city: c.key, count: c.count })),
    top_countries: s.topCountries.map((c) => ({ code: c.key, label: c.label, count: c.count })),
    modes: s.modes.map((m) => ({ mode: m.key, label: m.label, count: m.count })),
  });
}

// ---------------------------------------------------------------------------
// Server wiring
// ---------------------------------------------------------------------------

const server = new Server(
  { name: SERVER_NAME, version: SERVER_VERSION },
  {
    capabilities: { tools: {} },
    instructions:
      "HackDex is a multi-source hackathon aggregator. Use search_hackathons to find events by topic, category, mode, city, country, fee or closing window; get_hackathon for full details of one slug; closing_soon for deadlines in the next N days; list_sources and stats for index health. Dates are YYYY-MM-DD (UTC). Verify details on the organiser's official_url before registering.",
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
  const name = req.params.name;
  const rawArgs = req.params.arguments;
  const args: Args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};
  try {
    switch (name) {
      case "search_hackathons":
        return toolSearchHackathons(args);
      case "get_hackathon":
        return toolGetHackathon(args);
      case "closing_soon":
        return toolClosingSoon(args);
      case "list_sources":
        return toolListSources();
      case "stats":
        return toolStats();
      default:
        return fail(`Unknown tool: ${name}`);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    process.stderr.write(`[hackdex-mcp] ${name} failed: ${msg}\n`);
    return fail(`Tool '${name}' failed: ${msg}`);
  }
});

async function main(): Promise<void> {
  if (!dbExists()) {
    process.stderr.write(`[hackdex-mcp] warning: database not found at ${dbFile}; tool calls will report an error until it exists.\n`);
  } else {
    process.stderr.write(`[hackdex-mcp] using database ${dbFile}\n`);
  }
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`[hackdex-mcp] ${SERVER_NAME} ${SERVER_VERSION} ready on stdio\n`);
}

main().catch((e) => {
  process.stderr.write(`[hackdex-mcp] fatal: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});

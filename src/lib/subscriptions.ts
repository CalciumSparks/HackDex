/**
 * Saved-search subscriptions ("订阅这个筛选").
 *
 * A subscription is an opaque anonymous token bound to a canonical search-query string.
 * The token carries no PII; the stored params are normalised through parseSearchParams /
 * queryToParams so arbitrary garbage (unknown facets, invalid modes, oversized text) is
 * dropped before it ever hits the database or a feed builder.
 *
 * Node-only module (uses node:crypto + node:sqlite types) — do NOT import from client components.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { FEE_FILTER_LABELS, parseSearchParams, queryToParams, type SearchQuery } from "./search";
import { CATEGORY_BY_SLUG, ELIGIBILITY_LABELS, MODE_LABELS, STATUS_LABELS, type Mode, type Status, type EligibilityKey } from "./taxonomy";
import { CONTINENT_LABELS, countryByCode } from "./geo";
import { formatCny } from "./money";

// ---------------------------------------------------------------------------
// Constants + types
// ---------------------------------------------------------------------------

export const FEED_KINDS = ["rss", "atom", "ics", "json"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

export function isFeedKind(k: string): k is FeedKind {
  return (FEED_KINDS as readonly string[]).includes(k);
}

/** Safe, URL-friendly token shape: 16 chars base64url from 12 random bytes. */
export const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

const FEED_KIND_LABELS: Record<FeedKind, string> = {
  rss: "RSS 2.0",
  atom: "Atom 1.0",
  ics: "iCalendar (ICS)",
  json: "JSON Feed 1.1",
};

export const FEED_CONTENT_TYPES: Record<FeedKind, string> = {
  rss: "application/rss+xml; charset=utf-8",
  atom: "application/atom+xml; charset=utf-8",
  ics: "text/calendar; charset=utf-8",
  json: "application/feed+json; charset=utf-8",
};

export interface FeedUrls {
  rss: string;
  atom: string;
  ics: string;
  json: string;
}

export interface SubscriptionRow {
  id: number;
  token: string;
  params: string;
  email: string | null;
  created_at: string;
  last_access_at: string | null;
}

export interface Subscription {
  token: string;
  params: string;
  query: SearchQuery;
  /** Human-readable filter summary, e.g. "AI 与大模型 · 7 天内截止". */
  label: string;
  email: string | null;
  createdAt: string;
  lastAccessAt: string | null;
  urls: FeedUrls;
}

/**
 * SearchQuery with the optional `regions` facet some builds expose. Kept as a structural
 * intersection so this module compiles whether or not search.ts declares `regions` yet.
 */
export type QueryWithRegions = SearchQuery & { regions?: string[] };

// ---------------------------------------------------------------------------
// Base URL helpers
// ---------------------------------------------------------------------------

/** Public origin, no trailing slash. Falls back to localhost for dev. */
export function siteBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

/** Prefer the configured public origin; otherwise the request's own origin. */
export function baseUrlFromRequest(req: Request, fallback = siteBaseUrl()): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  try {
    return new URL(req.url).origin;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Param parsing + canonicalisation
// ---------------------------------------------------------------------------

const MAX_PARAM_LENGTH = 2000;
const MAX_LIST_ITEMS = 30;
const MAX_ITEM_LENGTH = 64;

function cleanList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    // Strip control chars + trim; reject pathologically long entries.
    const v = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_ITEM_LENGTH);
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

function asRecord(input: string | Record<string, string | string[] | undefined>): Record<string, string | string[] | undefined> {
  if (typeof input !== "string") return input;
  const rec: Record<string, string | string[]> = {};
  // Tolerate a leading "?" and raw query strings.
  const usp = new URLSearchParams(input.startsWith("?") ? input.slice(1) : input);
  for (const [k, v] of usp) {
    const key = k.trim().slice(0, 40);
    if (!key) continue;
    const prev = rec[key];
    if (prev === undefined) rec[key] = v;
    else if (Array.isArray(prev)) prev.push(v);
    else rec[key] = [prev, v];
  }
  return rec;
}

function listFromRecord(rec: Record<string, string | string[] | undefined>, key: string): string[] {
  const v = rec[key];
  if (v === undefined) return [];
  const arr = Array.isArray(v) ? v : v.split(",");
  return arr.map((s) => s.trim()).filter(Boolean);
}

export interface NormalizedParams {
  /** Canonical query string (no leading "?", no `page` / `size`). */
  params: string;
  query: SearchQuery;
}

/**
 * Turn an arbitrary query string / param record into a canonical SearchQuery + param string.
 *
 * - Every facet goes through `parseSearchParams`, which drops unknown/invalid values.
 * - `region` and `city` are merged into `cities` (so dedupe / geo filters pick them up),
 *   and `region` is also preserved on an optional `regions` array when supported.
 * - `page` / `size` are stripped: feeds always export the whole result set, never a page.
 */
export function normalizeSearchParams(input: string | Record<string, string | string[] | undefined>): NormalizedParams {
  let rec: Record<string, string | string[] | undefined>;
  if (typeof input === "string") {
    const trimmed = input.trim().slice(0, MAX_PARAM_LENGTH);
    rec = asRecord(trimmed);
  } else {
    rec = input;
  }

  const base = parseSearchParams(rec);
  const query = base as QueryWithRegions;

  // `region` is not a native search.ts facet yet: fold it into `cities` (and try `regions`).
  const regions = cleanList([...listFromRecord(rec, "region"), ...(Array.isArray(query.regions) ? query.regions : [])]);
  const cities = cleanList([...query.cities, ...regions]);
  query.cities = cities;
  if (regions.length > 0) query.regions = regions;

  query.page = 1;
  query.pageSize = 24;

  const p = queryToParams(query);
  p.delete("page");
  p.delete("size");
  if (regions.length > 0 && !p.has("region")) p.set("region", regions.join(","));

  return { params: p.toString(), query };
}

/** Parse a stored/canonical params string back into a SearchQuery. */
export function paramsToQuery(params: string | null | undefined): SearchQuery {
  return normalizeSearchParams(params ?? "").query;
}

// ---------------------------------------------------------------------------
// Human-readable label
// ---------------------------------------------------------------------------

const CONTINENT_ZH: Record<string, string> = {
  ...Object.fromEntries(Object.entries(CONTINENT_LABELS).map(([k, v]) => [k, v.zh])),
  online: "线上",
};

/** Short, deterministic description of a query's active filters (used in feed titles + CLI). */
export function describeQuery(q: SearchQuery): string {
  const parts: string[] = [];
  if (q.q) parts.push(`“${q.q}”`);

  const qr = q as QueryWithRegions;
  const cats = q.categories.map((c) => CATEGORY_BY_SLUG[c]?.zh ?? c);
  if (cats.length) parts.push(cats.join(" / "));

  if (q.modes.length) parts.push(q.modes.map((m) => MODE_LABELS[m as Mode]?.zh ?? m).join(" / "));
  if (q.statuses.length) parts.push(q.statuses.map((s) => STATUS_LABELS[s as Status]?.zh ?? s).join(" / "));

  const places = [...(qr.regions ?? []).filter((r) => !q.cities.includes(r)), ...q.cities];
  if (places.length) parts.push(places.join(" / "));

  const countries = q.countries.map((c) => countryByCode(c)?.zh ?? c);
  if (countries.length) parts.push(countries.join(" / "));
  if (q.continents.length) parts.push(q.continents.map((c) => CONTINENT_ZH[c] ?? c).join(" / "));

  if (q.eligibility.length) {
    parts.push(q.eligibility.map((e) => ELIGIBILITY_LABELS[e as EligibilityKey]?.zh ?? e).join(" / "));
  }

  if (q.closingIn !== null) parts.push(`${q.closingIn} 天内截止`);
  if (q.prizeMin !== null) parts.push(q.prizeMin === 0 ? "有现金奖金" : `奖金 ≥ ¥${formatCny(q.prizeMin)}`);
  if (q.fee) parts.push(FEE_FILTER_LABELS[q.fee]);
  else if (q.freeOnly) parts.push("免费参加");
  if (q.from) parts.push(`${q.from} 起开始`);
  if (q.to) parts.push(`${q.to} 前开始`);
  if (q.scope === "ended") parts.push("已结束");
  else if (q.scope === "all") parts.push("含已结束");
  if (q.sources.length) parts.push(q.sources.join(" / "));

  return parts.length > 0 ? parts.join(" · ") : "全部可报名";
}

/** "HackDex · AI 与大模型 · 7 天内截止" style feed title. */
export function feedTitle(q: SearchQuery): string {
  return `HackDex · ${describeQuery(q)}`;
}

/** Human-facing search page URL for a query (used as the feed's alternate link). */
export function searchPageUrl(q: SearchQuery, baseUrl: string = siteBaseUrl()): string {
  const p = queryToParams(q);
  p.delete("page");
  p.delete("size");
  if (q.sort === "relevance") p.delete("sort");
  if ((q as QueryWithRegions).regions?.length && !p.has("region")) p.set("region", (q as QueryWithRegions).regions!.join(","));
  const qs = p.toString();
  const base = baseUrl.replace(/\/+$/, "");
  return qs ? `${base}/?${qs}` : `${base}/`;
}

// ---------------------------------------------------------------------------
// Tokens + URLs
// ---------------------------------------------------------------------------

/** New opaque subscription token (12 random bytes → 16 base64url chars, no PII). */
export function newToken(): string {
  return crypto.randomBytes(12).toString("base64url");
}

export function isValidToken(token: string | null | undefined): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function subscriptionUrls(token: string, baseUrl: string = siteBaseUrl()): FeedUrls {
  const base = baseUrl.replace(/\/+$/, "");
  const prefix = `${base}/api/feeds/saved/${encodeURIComponent(token)}`;
  return {
    rss: `${prefix}/rss`,
    atom: `${prefix}/atom`,
    ics: `${prefix}/ics`,
    json: `${prefix}/json`,
  };
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().slice(0, 254);
  return EMAIL_RE.test(v) ? v : null;
}

export interface CreateSubscriptionResult {
  token: string;
  params: string;
}

/**
 * Validate + canonicalise `paramsString`, persist a new subscription and return its token.
 * Never throws on junk input: invalid facets are simply dropped by parseSearchParams.
 */
export function createSubscription(
  db: DatabaseSync,
  paramsString: string | Record<string, string | string[] | undefined>,
  email?: string | null,
): CreateSubscriptionResult {
  const { params } = normalizeSearchParams(paramsString);
  const mail = normalizeEmail(email);
  const createdAt = new Date().toISOString();
  const insert = db.prepare("INSERT INTO subscriptions (token, params, email, created_at) VALUES (?,?,?,?)");
  for (let attempt = 0; attempt < 4; attempt++) {
    const token = newToken();
    try {
      insert.run(token, params, mail, createdAt);
      return { token, params };
    } catch (e) {
      // Extremely unlikely token collision — retry with a fresh token.
      const msg = e instanceof Error ? e.message : String(e);
      if (!/UNIQUE/i.test(msg)) throw e;
    }
  }
  throw new Error("failed to allocate subscription token");
}

interface RawSubscriptionRow {
  id: number;
  token: string;
  params: string;
  email: string | null;
  created_at: string;
  last_access_at: string | null;
}

export function getSubscriptionRow(db: DatabaseSync, token: string): SubscriptionRow | null {
  if (!isValidToken(token)) return null;
  const row = db
    .prepare("SELECT id, token, params, email, created_at, last_access_at FROM subscriptions WHERE token = ?")
    .get(token) as unknown as RawSubscriptionRow | undefined;
  if (!row) return null;
  return {
    id: Number(row.id),
    token: String(row.token),
    params: String(row.params),
    email: row.email ?? null,
    created_at: String(row.created_at),
    last_access_at: row.last_access_at ?? null,
  };
}

function toSubscription(row: SubscriptionRow, baseUrl: string): Subscription {
  const { params, query } = normalizeSearchParams(row.params);
  return {
    token: row.token,
    params,
    query,
    label: describeQuery(query),
    email: row.email,
    createdAt: row.created_at,
    lastAccessAt: row.last_access_at,
    urls: subscriptionUrls(row.token, baseUrl),
  };
}

export function listSubscriptions(db: DatabaseSync, baseUrl: string = siteBaseUrl()): Subscription[] {
  const rows = db
    .prepare("SELECT id, token, params, email, created_at, last_access_at FROM subscriptions ORDER BY created_at DESC, id DESC")
    .all() as unknown as RawSubscriptionRow[];
  return rows.map((r) =>
    toSubscription(
      {
        id: Number(r.id),
        token: String(r.token),
        params: String(r.params),
        email: r.email ?? null,
        created_at: String(r.created_at),
        last_access_at: r.last_access_at ?? null,
      },
      baseUrl,
    ),
  );
}

/** Resolve a token to its saved SearchQuery (null when unknown or malformed). */
export function resolveSubscription(db: DatabaseSync, token: string): SearchQuery | null {
  const row = getSubscriptionRow(db, token);
  if (!row) return null;
  return paramsToQuery(row.params);
}

/** Update last_access_at for a token; returns true when a row was touched. */
export function touchSubscription(db: DatabaseSync, token: string): boolean {
  if (!isValidToken(token)) return false;
  const res = db.prepare("UPDATE subscriptions SET last_access_at = ? WHERE token = ?").run(new Date().toISOString(), token);
  return Number(res.changes) > 0;
}

/** Remove a subscription; returns true when a row was deleted. */
export function deleteSubscription(db: DatabaseSync, token: string): boolean {
  if (!isValidToken(token)) return false;
  const res = db.prepare("DELETE FROM subscriptions WHERE token = ?").run(token);
  return Number(res.changes) > 0;
}

// ---------------------------------------------------------------------------
// Public (API) shape
// ---------------------------------------------------------------------------

/** Serialisable description of a subscription (no internal ids). */
export function subscriptionPayload(sub: Subscription) {
  const q = sub.query as QueryWithRegions;
  return {
    token: sub.token,
    params: sub.params,
    label: sub.label,
    query: {
      q: q.q,
      categories: q.categories,
      modes: q.modes,
      statuses: q.statuses,
      scope: q.scope,
      continents: q.continents,
      countries: q.countries,
      cities: q.cities,
      regions: q.regions ?? [],
      eligibility: q.eligibility,
      prizeMin: q.prizeMin,
      closingIn: q.closingIn,
      from: q.from,
      to: q.to,
      freeOnly: q.freeOnly,
      fee: q.fee,
      sources: q.sources,
      sort: q.sort,
    },
    urls: sub.urls,
    createdAt: sub.createdAt,
    lastAccessAt: sub.lastAccessAt,
  };
}

export { FEED_KIND_LABELS };

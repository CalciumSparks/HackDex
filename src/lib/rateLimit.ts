import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";
import { verifyApiKey, type ApiKeyMeta } from "./apiKeys";
import type { EventView } from "./types";

/**
 * Rate limiting for the public API.
 *
 * Two windows:
 *  - per-minute: in-memory fixed window (bucketed by epoch minute), per process. Great for
 *    stopping bursts; resets naturally every minute.
 *  - per-day:    persisted in `api_usage_daily (day, subject, count)` so limits survive
 *    restarts and are shared across server instances that point at the same SQLite file.
 *
 * Subjects are opaque strings: `ip:<addr>` for anonymous callers, `key:<id>` for API keys.
 */

export type RateTierName = "anonymous" | "free" | "partner";

export interface RateTier {
  name: RateTierName;
  /** Requests allowed per minute. */
  perMinute: number;
  /** Requests allowed per UTC day. */
  perDay: number;
  /** Human-readable policy id echoed in `X-RateLimit-Policy`. */
  label: string;
}

export const RATE_TIERS: Record<RateTierName, RateTier> = {
  anonymous: { name: "anonymous", perMinute: 60, perDay: 1000, label: "anonymous; 60/min; 1000/day" },
  free: { name: "free", perMinute: 120, perDay: 5000, label: "free-key; 120/min; 5000/day" },
  partner: { name: "partner", perMinute: 600, perDay: 50000, label: "partner; 600/min; 50000/day" },
};

export function tierForApiKeyTier(tier: string | null | undefined): RateTier {
  return tier === "partner" ? RATE_TIERS.partner : RATE_TIERS.free;
}

export interface RateLimitResult {
  ok: boolean;
  /** Remaining requests in whichever window is exhausted first (minute or day). */
  remaining: number;
  /** The most restrictive applicable limit (per-minute or per-day remaining cap). */
  limit: number;
  /** ISO timestamp when the tightest window resets. */
  resetAt: string;
  /** Seconds until a retry can succeed (0 when ok). */
  retryAfterSeconds: number;
  tier: RateTier;
  scope: "minute" | "day";
}

interface MinuteBucket {
  count: number;
  resetAt: number;
}

const minuteBuckets = new Map<string, MinuteBucket>();
const MINUTE_MS = 60_000;

/** In-memory per-minute counter (also used for non-API limits such as key creation). */
const extraBuckets = new Map<string, MinuteBucket>();

function sweepMinuteBuckets(nowMs: number): void {
  if (minuteBuckets.size < 5000) return;
  for (const [k, b] of minuteBuckets) if (b.resetAt <= nowMs) minuteBuckets.delete(k);
}

/**
 * Generic in-memory sliding/fixed window limiter for non-DB limits (e.g. key creation).
 * Returns `{ ok, remaining, limit, retryAfterSeconds }`.
 */
export function checkMemoryLimit(key: string, limit: number, windowMs: number, now: Date = new Date()): { ok: boolean; remaining: number; limit: number; retryAfterSeconds: number } {
  const nowMs = now.getTime();
  const bucket = extraBuckets.get(key);
  if (!bucket || bucket.resetAt <= nowMs) {
    const resetAt = nowMs + windowMs;
    extraBuckets.set(key, { count: 1, resetAt });
    return { ok: true, remaining: Math.max(0, limit - 1), limit, retryAfterSeconds: 0 };
  }
  if (bucket.count >= limit) {
    return { ok: false, remaining: 0, limit, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1000)) };
  }
  bucket.count++;
  return { ok: true, remaining: Math.max(0, limit - bucket.count), limit, retryAfterSeconds: 0 };
}

/** UTC day key `YYYY-MM-DD`. */
export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function subjectForIp(ip: string): string {
  return `ip:${ip}`;
}

export function subjectForKey(keyId: number): string {
  return `key:${keyId}`;
}

/**
 * Check and consume one request for `subject` under `tier`.
 * Order: minute window first (in-memory), then the daily window (SQLite). A request
 * rejected by the daily window still consumed its minute slot — that's fine, it resets
 * within a minute. When the daily counter write fails (e.g. read-only DB) the request is
 * allowed and only the minute limit applies.
 */
export function checkRateLimit(db: DatabaseSync, subject: string, tier: RateTier = RATE_TIERS.anonymous, now: Date = new Date()): RateLimitResult {
  const nowMs = now.getTime();
  const day = utcDay(now);
  const minuteBucketStart = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const minuteResetAt = minuteBucketStart + MINUTE_MS;

  // --- minute window ---
  const mKey = `${subject}:${minuteBucketStart}`;
  let mBucket = minuteBuckets.get(mKey);
  if (!mBucket) {
    sweepMinuteBuckets(nowMs);
    mBucket = { count: 0, resetAt: minuteResetAt };
    minuteBuckets.set(mKey, mBucket);
  }
  mBucket.count++;
  const minuteOk = mBucket.count <= tier.perMinute;
  const minuteRemaining = Math.max(0, tier.perMinute - mBucket.count);

  // --- day window (persisted) ---
  let dayCount = 0;
  let dayPersisted = true;
  try {
    const row = db
      .prepare(
        `INSERT INTO api_usage_daily (day, subject, count) VALUES (?, ?, 1)
         ON CONFLICT(day, subject) DO UPDATE SET count = count + 1
         RETURNING count`,
      )
      .get(day, subject) as { count: number } | undefined;
    dayCount = row?.count ?? 1;
  } catch {
    dayPersisted = false;
    dayCount = 1;
    // Read-only / locked DB: fall back to counting the minute bucket only.
  }
  const dayOk = !dayPersisted || dayCount <= tier.perDay;
  const dayRemaining = Math.max(0, tier.perDay - dayCount);

  const ok = minuteOk && dayOk;
  const scope: "minute" | "day" = !minuteOk ? "minute" : "day";
  const remaining = Math.min(minuteRemaining, dayRemaining);
  // `limit` mirrors the cap of the window that is closest to exhaustion so clients can
  // compare remaining/limit meaningfully.
  const limit = minuteRemaining <= dayRemaining ? tier.perMinute : tier.perDay;
  const dayReset = new Date(`${day}T00:00:00.000Z`);
  dayReset.setUTCDate(dayReset.getUTCDate() + 1);
  const resetAtMs = minuteRemaining <= dayRemaining ? minuteResetAt : dayReset.getTime();
  const retryAfterSeconds = ok ? 0 : Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000));

  return {
    ok,
    remaining,
    limit,
    resetAt: new Date(resetAtMs).toISOString(),
    retryAfterSeconds,
    tier,
    scope,
  };
}

/** Best-effort client IP from common proxy headers, falling back to a stable bucket. */
export function clientIp(req: Request): string {
  const h = req.headers;
  const cf = h.get("cf-connecting-ip");
  if (cf && cf.trim()) return normalizeIp(cf.trim());
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return normalizeIp(first);
  }
  const real = h.get("x-real-ip");
  if (real && real.trim()) return normalizeIp(real.trim());
  return "unknown";
}

function normalizeIp(ip: string): string {
  const s = ip.trim();
  // Strip IPv6 brackets / port suffixes ("[::1]:3000" or "1.2.3.4:5678").
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    return end > 0 ? s.slice(1, end) : s;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(s)) return s.slice(0, s.lastIndexOf(":"));
  return s;
}

/** Headers attached to every v1 API response (rate limit + CORS + policy). */
export function rateHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(r.limit),
    "X-RateLimit-Remaining": String(r.remaining),
    "X-RateLimit-Reset": r.resetAt,
    "X-RateLimit-Policy": r.tier.label,
    "X-RateLimit-Tier": r.tier.name,
  };
}

/** Current UTC time as ISO string (exported so tests can inject a clock if needed). */
export function rateNowIso(): string {
  return nowIso();
}

// ---------------------------------------------------------------------------
// HTTP plumbing shared by the /api/v1/** route handlers
// ---------------------------------------------------------------------------

export const API_VERSION = "1.0";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "X-API-Key, Content-Type, Authorization",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Policy, X-RateLimit-Tier",
};

export const API_CACHE_CONTROL = "public, max-age=60, s-maxage=120";

export interface ApiCaller {
  /** Rate-limit bucket: `key:<id>` for API keys, `ip:<addr>` for anonymous callers. */
  subject: string;
  tier: RateTier;
  /** Verified key metadata (null for anonymous or when an invalid key was supplied). */
  key: ApiKeyMeta | null;
  authenticated: boolean;
}

/** Raw API key from `X-API-Key` or `Authorization: Bearer <key>` (null when absent). */
export function rawApiKey(req: Request): string | null {
  const x = req.headers.get("x-api-key");
  if (x && x.trim()) return x.trim();
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (m && m[1].trim()) return m[1].trim();
  }
  return null;
}

/**
 * Resolve the caller: a valid key gets its tier's limits, anything else (no key, malformed
 * or revoked key) is anonymous and limited per client IP.
 */
export function resolveCaller(req: Request, db: DatabaseSync): ApiCaller {
  const raw = rawApiKey(req);
  if (raw) {
    const key = verifyApiKey(db, raw);
    if (key) {
      return { subject: subjectForKey(key.id), tier: tierForApiKeyTier(key.tier), key, authenticated: true };
    }
  }
  return { subject: subjectForIp(clientIp(req)), tier: RATE_TIERS.anonymous, key: null, authenticated: false };
}

/**
 * Enforce the rate limit for the caller and run `compute` to produce the JSON body.
 * Returns a ready Response with rate-limit headers, CORS headers and cache headers, or a
 * 429 JSON response with `Retry-After` when the caller is over quota.
 */
export function limitedJson(
  req: Request,
  db: DatabaseSync,
  compute: (caller: ApiCaller) => unknown,
  opts: { cacheControl?: string; status?: number; extraHeaders?: Record<string, string>; skipRateLimit?: boolean } = {},
): Response {
  let caller: ApiCaller;
  try {
    caller = resolveCaller(req, db);
  } catch {
    return errorJson(503, "service_unavailable");
  }
  let rate: RateLimitResult | null = null;
  if (!opts.skipRateLimit) {
    try {
      rate = checkRateLimit(db, caller.subject, caller.tier);
    } catch {
      rate = null;
    }
    if (rate && !rate.ok) {
      return new Response(JSON.stringify({ error: "rate_limited", retry_after_seconds: rate.retryAfterSeconds }), {
        status: 429,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Retry-After": String(rate.retryAfterSeconds),
          ...rateHeaders(rate),
          ...CORS_HEADERS,
        },
      });
    }
  }
  const body = compute(caller);
  if (body instanceof Response) {
    // Handlers that need a bespoke status (404 / 201 …) build their own Response; we still
    // attach rate-limit headers so every v1 answer carries the same quota metadata.
    for (const [k, v] of Object.entries(rate ? rateHeaders(rate) : {})) body.headers.set(k, v);
    for (const [k, v] of Object.entries(CORS_HEADERS)) if (!body.headers.has(k)) body.headers.set(k, v);
    return body;
  }
  return new Response(JSON.stringify(body), {
    status: opts.status ?? 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": opts.cacheControl ?? API_CACHE_CONTROL,
      ...(rate ? rateHeaders(rate) : {}),
      ...CORS_HEADERS,
      ...(opts.extraHeaders ?? {}),
    },
  });
}

/** JSON error response with CORS + no-store. */
export function errorJson(status: number, error: string, extra?: Record<string, unknown>, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ error, ...(extra ?? {}) }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

/** Shared event item shape for the public v1 API (`/events` and `/hackathons/closing`). */
export function v1EventItem(e: EventView) {
  const feeKnown = e.cost !== "unknown" || e.fee_amount !== null || e.fee_raw !== null;
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    title_alt: e.title_alt,
    summary: e.summary,
    organizer: e.organizer,
    status: e.status,
    days_left: e.days_left,
    mode: e.mode,
    city: e.city,
    country: e.country,
    country_code: e.country_code,
    start_date: e.start_date,
    end_date: e.end_date,
    reg_deadline: e.reg_deadline,
    deadline_kind: e.deadline_kind,
    prize_raw: e.prize_raw,
    prize_cny: e.prize_cny,
    prize_currency: e.prize_currency,
    cost: e.cost,
    fee_amount: e.fee_amount,
    fee_currency: e.fee_currency,
    fee_cny: e.fee_cny,
    fee: feeKnown
      ? {
          cost: e.cost,
          amount: e.fee_amount,
          currency: e.fee_currency,
          cny: e.fee_cny,
          per_team: e.fee_per_team === 1,
          raw: e.fee_raw,
        }
      : null,
    categories: e.categories,
    eligibility: e.eligibility,
    tags: e.tags,
    cover_image: e.cover_image,
    official_url: e.official_url,
    apply_url: e.apply_url,
    quality_score: e.quality_score,
    source_count: e.source_count,
    sources: e.sources,
    last_verified_at: e.last_verified_at,
    url: `/events/${e.slug}`,
  };
}

/** Deadline instant used by the closing-soon feed: reg_deadline, else end of start_date (UTC). */
export function closingDeadlineMs(e: Pick<EventView, "reg_deadline" | "start_date">): number | null {
  const iso = e.reg_deadline ?? (e.start_date ? `${e.start_date}T23:59:59Z` : null);
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

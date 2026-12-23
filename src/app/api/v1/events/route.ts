import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { parseSearchParams, searchEvents } from "@/lib/search";
import { API_VERSION, CORS_HEADERS, errorJson, limitedJson, v1EventItem } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/events
 *
 * Public search API (v1). Same filters as the web search:
 *   ?q=agent&category=ai,web3&mode=online&status=open&scope=live&continent=asia
 *   &country=CN&city=上海&elig=students&prize=50000&closing=7&from=2027-01-01&to=2027-03-01
 *   &free=1&fee=free|paid|amount&source=devpost,mlh&sort=relevance|deadline|soon|prize|newest|quality
 *   &page=1&page_size=24   (alias: size=)
 *
 * Auth: optional `X-API-Key: hd_live_…` header (or `Authorization: Bearer hd_live_…`).
 * Without a key the caller is anonymous and limited per IP.
 */
function toRecord(url: URL): Record<string, string | string[]> {
  const raw: Record<string, string | string[]> = {};
  for (const [k, v] of url.searchParams.entries()) {
    // Keep repeated params as arrays so `?category=ai&category=web3` works like comma lists.
    const prev = raw[k];
    if (prev === undefined) raw[k] = v;
    else if (Array.isArray(prev)) prev.push(v);
    else raw[k] = [prev, v];
  }
  return raw;
}

export async function GET(req: Request) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }

  return limitedJson(req, db, () => {
    const url = new URL(req.url);
    const raw = toRecord(url);
    // Accept `page_size` as a first-class alias for the web app's `size`.
    if (raw.page_size !== undefined && raw.size === undefined) raw.size = raw.page_size;
    delete raw.page_size;

    const query = parseSearchParams(raw);
    // Public API allows a slightly wider page size range than the web list.
    const sizeRaw = url.searchParams.get("size") ?? url.searchParams.get("page_size");
    if (sizeRaw !== null) {
      const n = Math.floor(Number(sizeRaw));
      if (Number.isFinite(n)) query.pageSize = Math.min(100, Math.max(1, n));
    }

    const now = new Date();
    const result = searchEvents(db, query, now);
    return {
      api_version: API_VERSION,
      query: {
        q: query.q,
        category: query.categories,
        mode: query.modes,
        status: query.statuses,
        scope: query.scope,
        continent: query.continents,
        country: query.countries,
        city: query.cities,
        elig: query.eligibility,
        prize_min_cny: query.prizeMin,
        closing_within_days: query.closingIn,
        from: query.from,
        to: query.to,
        free: query.freeOnly,
        fee: query.fee,
        source: query.sources,
        sort: query.sort,
        page: result.page,
        page_size: result.pageSize,
      },
      total: result.total,
      pages: result.pages,
      page: result.page,
      page_size: result.pageSize,
      took_ms: result.tookMs,
      generated_at: now.toISOString(),
      items: result.items.map(v1EventItem),
    };
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400", "Cache-Control": "public, max-age=600" },
  });
}


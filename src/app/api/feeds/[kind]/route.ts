import { getDb } from "@/lib/db";
import { searchAll } from "@/lib/search";
import { buildFeed, isFeedKindName } from "@/lib/feeds";
import {
  baseUrlFromRequest,
  describeQuery,
  feedTitle,
  normalizeSearchParams,
  searchPageUrl,
  type QueryWithRegions,
} from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

const CACHE_CONTROL = "public, max-age=300, s-maxage=900";

function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * GET /api/feeds/:kind?category=ai&closing=7&sort=deadline
 *
 * Public feeds over the default live corpus, filtered with the exact same query params as
 * the search page. `kind` ∈ rss | atom | ics | json. Whole result set (no pagination);
 * capped at 300 items so the payload stays bounded.
 */
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  if (!isFeedKindName(kind)) {
    return jsonError(404, "not_found", { kinds: ["rss", "atom", "ics", "json"] });
  }

  const url = new URL(req.url);
  const rec: Record<string, string | string[]> = {};
  url.searchParams.forEach((v, k) => {
    const prev = rec[k];
    if (prev === undefined) rec[k] = v;
    else if (Array.isArray(prev)) prev.push(v);
    else rec[k] = [prev, v];
  });

  // `link` reflects exactly what the user asked for (drives the "在搜索页打开" link).
  const { query } = normalizeSearchParams(rec);
  query.page = 1;
  query.pageSize = 60;
  // Public feeds always describe the live corpus unless explicitly asked for another scope.
  if (!rec.scope) query.scope = "live";

  const base = baseUrlFromRequest(req);
  // The alternate link mirrors the search page for the caller's own filters (before the implicit sort below).
  const link = searchPageUrl(query, base);
  // Explicit sort is preserved; otherwise feed items are listed by deadline (soonest first).
  if (!rec.sort) query.sort = "deadline";

  const db = getDb();
  const now = new Date();
  const events = searchAll(db, query, now).slice(0, 300);

  const selfParams = new URLSearchParams(url.searchParams);
  const selfSuffix = selfParams.toString();
  const selfBase = `${base}/api/feeds/${kind}`;
  const feedUrl = selfSuffix ? `${selfBase}?${selfSuffix}` : selfBase;

  const label = describeQuery(query);
  const title = feedTitle(query);
  const description = `HackDex 聚合的${label === "全部可报名" ? "全部正在报名 / 进行中" : `「${label}」`}黑客松与 AI 赛事，共 ${events.length} 场。多源采集、自动去重、实时推导报名状态；以主办方官方页面为准。`;

  const built = buildFeed(kind, {
    title,
    description,
    link,
    feedUrl,
    baseUrl: base,
    items: events,
    now,
  });

  return new Response(built.body, {
    status: 200,
    headers: {
      "Content-Type": built.contentType,
      "Cache-Control": CACHE_CONTROL,
      "Access-Control-Allow-Origin": "*",
      "X-HackDex-Feed": kind,
      "X-HackDex-Items": String(events.length),
      ...(kind === "ics" ? { "Content-Disposition": 'inline; filename="hackdex.ics"' } : {}),
    },
  });
}

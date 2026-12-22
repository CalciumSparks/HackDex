import { getDb } from "@/lib/db";
import { searchAll } from "@/lib/search";
import { buildFeed, isFeedKindName } from "@/lib/feeds";
import {
  baseUrlFromRequest,
  describeQuery,
  feedTitle,
  isValidToken,
  resolveSubscription,
  searchPageUrl,
  subscriptionUrls,
  touchSubscription,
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
 * GET /api/feeds/saved/:token/:kind
 *
 * Per-subscription feed: resolves the stored (canonicalised) query, runs it against the live
 * index and renders RSS / Atom / iCalendar / JSON Feed. Unknown or malformed tokens and
 * unknown kinds return 404 { error: "not_found" }. Touches last_access_at on every hit.
 */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; kind: string }> }) {
  const { token, kind } = await ctx.params;
  if (!isValidToken(token)) return jsonError(404, "not_found");
  if (!isFeedKindName(kind)) return jsonError(404, "not_found");

  const db = getDb();
  const query = resolveSubscription(db, token);
  if (!query) return jsonError(404, "not_found");
  touchSubscription(db, token);

  // Saved feeds always export the whole live result set, never a single page; deadline order.
  const q = query as QueryWithRegions;
  q.page = 1;
  q.pageSize = 60;
  if (q.sort === "relevance") q.sort = "deadline";

  const now = new Date();
  const events = searchAll(db, q, now).slice(0, 300);
  const base = baseUrlFromRequest(req);
  const urls = subscriptionUrls(token, base);
  const label = describeQuery(q);
  const title = feedTitle(q);
  const description = `HackDex 保存的筛选「${label}」：当前匹配 ${events.length} 场正在报名 / 进行中的黑客松与 AI 赛事。多源采集、自动去重；以主办方官方页面为准。`;
  const link = searchPageUrl(q, base);

  const built = buildFeed(kind, {
    title,
    description,
    link,
    feedUrl: urls[kind],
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
      "X-HackDex-Feed": "saved",
      "X-HackDex-Kind": kind,
      "X-HackDex-Items": String(events.length),
      ...(kind === "ics" ? { "Content-Disposition": 'inline; filename="hackdex-saved.ics"' } : {}),
    },
  });
}

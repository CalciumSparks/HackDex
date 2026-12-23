import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { DEFAULT_QUERY, searchAll, type SearchQuery } from "@/lib/search";
import { isLiveStatus } from "@/lib/status";
import { API_VERSION, CORS_HEADERS, closingDeadlineMs, errorJson, limitedJson, v1EventItem } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/hackathons/closing?days=14&limit=50&category=ai&mode=online
 *
 * Closing-soon feed: live events whose deadline (reg_deadline, else end of start_date UTC)
 * falls within the next `days` days (default 14, max 90), sorted by deadline ascending.
 */
export async function GET(req: Request) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }

  return limitedJson(req, db, () => {
    const url = new URL(req.url);
    const sp = url.searchParams;
    const now = new Date();
    const nowMs = now.getTime();

    const daysRaw = Number(sp.get("days") ?? 14);
    const days = Number.isFinite(daysRaw) ? Math.min(90, Math.max(1, Math.floor(daysRaw))) : 14;
    const limitRaw = Number(sp.get("limit") ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.floor(limitRaw))) : 50;

    const categories = (sp.get("category") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const modes = (sp.get("mode") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((m): m is SearchQuery["modes"][number] => m === "online" || m === "offline" || m === "hybrid" || m === "unknown");
    // `closing` on the query means "days until deadline is at most N" — the window itself.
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
      const diffDays = Math.ceil((dl - nowMs) / 86_400_000);
      return diffDays >= 0 && diffDays <= days;
    });
    candidates.sort((a, b) => {
      const da = closingDeadlineMs(a) ?? Number.MAX_SAFE_INTEGER;
      const dbMs = closingDeadlineMs(b) ?? Number.MAX_SAFE_INTEGER;
      if (da !== dbMs) return da - dbMs;
      return (b.quality_score ?? 0) - (a.quality_score ?? 0) || a.id - b.id;
    });
    const items = candidates.slice(0, limit);

    return {
      api_version: API_VERSION,
      generated_at: now.toISOString(),
      days,
      filters: { category: categories, mode: modes },
      total: candidates.length,
      returned: items.length,
      items: items.map(v1EventItem),
    };
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400", "Cache-Control": "public, max-age=600" },
  });
}

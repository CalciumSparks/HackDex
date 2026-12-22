import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { parseSearchParams, searchEvents } from "@/lib/search";

export const dynamic = "force-dynamic";

/**
 * Public read-only JSON API.
 * GET /api/events?q=agent&category=ai&mode=online&closing=7&sort=deadline&page=1&size=24
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw: Record<string, string | string[]> = {};
  url.searchParams.forEach((v, k) => {
    raw[k] = v;
  });
  const query = parseSearchParams(raw);
  query.pageSize = Math.min(60, Math.max(1, Number(url.searchParams.get("size") ?? 24)));
  const db = getDb();
  const result = searchEvents(db, query);

  const body = {
    query: { q: query.q, categories: query.categories, modes: query.modes, statuses: query.statuses, scope: query.scope, sort: query.sort, page: result.page, pageSize: result.pageSize },
    total: result.total,
    pages: result.pages,
    tookMs: result.tookMs,
    generatedAt: new Date().toISOString(),
    items: result.items.map((e) => ({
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
    })),
  };
  return NextResponse.json(body, {
    headers: {
      "Cache-Control": "public, max-age=120, s-maxage=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

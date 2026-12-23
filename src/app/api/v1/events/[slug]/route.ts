import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { getEventDetail, resolveMergedSlug } from "@/lib/search";
import { changesForEvent } from "@/lib/changes";
import { API_VERSION, CORS_HEADERS, errorJson, limitedJson } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/events/:slug — full canonical event: merged fields, per-source records,
 * field provenance/confidence, registration fee breakdown and the last 5 tracked changes.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }
  const { slug } = await ctx.params;
  let key: string;
  try {
    key = decodeURIComponent(slug);
  } catch {
    key = slug;
  }

  return limitedJson(req, db, () => {
    const now = new Date();
    const ev = getEventDetail(db, key);
    if (!ev || ev.merged_into || !ev.is_active) {
      // A merged slug points callers to the surviving canonical record.
      const target = resolveMergedSlug(db, key);
      if (target) {
        return new Response(
          JSON.stringify({ api_version: API_VERSION, error: "merged", merged_into: target, detail_url: `/api/v1/events/${target}` }),
          { status: 301, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", Location: `/api/v1/events/${encodeURIComponent(target)}` } },
        );
      }
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const changes = changesForEvent(db, ev.id, 5).map((c) => ({
      field: c.field,
      old_value: c.old_value,
      new_value: c.new_value,
      changed_at: c.created_at,
    }));
    const feeKnown = ev.cost !== "unknown" || ev.fee_amount !== null || ev.fee_raw !== null;
    return {
      api_version: API_VERSION,
      id: ev.id,
      slug: ev.slug,
      title: ev.title,
      title_alt: ev.title_alt,
      summary: ev.summary,
      description: ev.description,
      organizer: ev.organizer,
      organizer_url: ev.organizer_url,
      status: ev.status,
      days_left: ev.days_left,
      deadline_at: ev.deadline_at,
      mode: ev.mode,
      city: ev.city,
      city_en: ev.city_en,
      region: ev.region,
      country: ev.country,
      country_code: ev.country_code,
      continent: ev.continent,
      venue: ev.venue,
      lat: ev.lat,
      lng: ev.lng,
      start_at: ev.start_at,
      end_at: ev.end_at,
      start_date: ev.start_date,
      end_date: ev.end_date,
      reg_deadline: ev.reg_deadline,
      deadline_kind: ev.deadline_kind,
      prize_raw: ev.prize_raw,
      prize_cny: ev.prize_cny,
      prize_currency: ev.prize_currency,
      prize_amount: ev.prize_amount,
      team_min: ev.team_min,
      team_max: ev.team_max,
      team_raw: ev.team_raw,
      eligibility_raw: ev.eligibility_raw,
      eligibility: ev.eligibility,
      cost: ev.cost,
      fee_raw: ev.fee_raw,
      fee_amount: ev.fee_amount,
      fee_currency: ev.fee_currency,
      fee_cny: ev.fee_cny,
      fee_evidence: ev.fee_evidence,
      fee_per_team: ev.fee_per_team,
      fee: feeKnown
        ? {
            cost: ev.cost,
            amount: ev.fee_amount,
            currency: ev.fee_currency,
            cny: ev.fee_cny,
            per_team: ev.fee_per_team === 1,
            raw: ev.fee_raw,
            evidence: ev.fee_evidence,
          }
        : null,
      categories: ev.categories,
      tags: ev.tags,
      cover_image: ev.cover_image,
      official_url: ev.official_url,
      apply_url: ev.apply_url,
      participants_count: ev.participants_count,
      quality_score: ev.quality_score,
      trust_score: ev.trust_score,
      source_count: ev.source_count,
      sources: ev.sources,
      source_records: ev.sourceRecords.map((s) => ({
        source: s.sourceId,
        name: s.sourceName,
        trust_weight: s.trustWeight,
        external_id: s.externalId,
        title: s.title,
        source_url: s.sourceUrl,
        apply_url: s.applyUrl,
        start_date: s.startDate,
        end_date: s.endDate,
        reg_deadline: s.regDeadline,
        mode: s.mode,
        city: s.city,
        country: s.country,
        prize_raw: s.prizeRaw,
        prize_cny: s.prizeCny,
        organizer: s.organizer,
        first_seen_at: s.firstSeenAt,
        last_seen_at: s.lastSeenAt,
        last_changed_at: s.lastChangedAt,
        verified_at: s.verifiedAt,
      })),
      field_sources: ev.fieldSources,
      field_confidence: ev.fieldConfidence,
      last_verified_at: ev.last_verified_at,
      url: `/events/${ev.slug}`,
      detail_url: `/api/v1/events/${ev.slug}`,
      changes,
      generated_at: now.toISOString(),
    };
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400", "Cache-Control": "public, max-age=600" },
  });
}

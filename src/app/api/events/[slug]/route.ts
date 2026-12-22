import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getEventDetail } from "@/lib/search";

export const dynamic = "force-dynamic";

/** GET /api/events/:slug — full canonical event with all merged source records. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const db = getDb();
  const ev = getEventDetail(db, slug);
  if (!ev || ev.merged_into || !ev.is_active) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json(
    {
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
      prize_amount: ev.prize_amount,
      prize_currency: ev.prize_currency,
      prize_cny: ev.prize_cny,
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
      categories: ev.categories,
      tags: ev.tags,
      cover_image: ev.cover_image,
      official_url: ev.official_url,
      apply_url: ev.apply_url,
      participants_count: ev.participants_count,
      quality_score: ev.quality_score,
      trust_score: ev.trust_score,
      source_count: ev.source_count,
      last_verified_at: ev.last_verified_at,
      field_sources: ev.fieldSources,
      field_confidence: ev.fieldConfidence,
      sources: ev.sourceRecords.map((s) => ({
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
      generatedAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "public, max-age=60", "Access-Control-Allow-Origin": "*" } },
  );
}

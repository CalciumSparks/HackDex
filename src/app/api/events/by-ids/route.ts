import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { computeStatus } from "@/lib/status";
import type { LightEvent } from "@/lib/recommend";

export const dynamic = "force-dynamic";

const SEP = "\u001f";
const MAX_IDS = 60;

const SELECT = `e.id, e.slug, e.title, e.title_alt, e.summary, e.mode, e.city, e.country, e.country_code,
  e.start_date, e.end_date, e.start_at, e.end_at, e.reg_deadline, e.reg_start_at, e.prize_cny, e.prize_raw,
  e.cost, e.fee_amount, e.fee_currency, e.fee_cny, e.fee_per_team, e.cover_image, e.organizer,
  e.source_count, e.quality_score, e.locale,
  (SELECT group_concat(category, '${SEP}') FROM event_categories ec WHERE ec.event_id = e.id) AS cats,
  (SELECT group_concat(key, '${SEP}') FROM event_eligibility ee WHERE ee.event_id = e.id) AS eligs,
  (SELECT group_concat(tag, '${SEP}') FROM event_tags et WHERE et.event_id = e.id) AS tags`;

interface Row {
  id: number;
  slug: string;
  title: string;
  title_alt: string | null;
  summary: string | null;
  mode: string;
  city: string | null;
  country: string | null;
  country_code: string | null;
  start_date: string | null;
  end_date: string | null;
  start_at: string | null;
  end_at: string | null;
  reg_deadline: string | null;
  reg_start_at: string | null;
  prize_cny: number | null;
  prize_raw: string | null;
  cost: string;
  fee_amount: number | null;
  fee_currency: string | null;
  fee_cny: number | null;
  fee_per_team: number;
  cover_image: string | null;
  organizer: string | null;
  source_count: number;
  quality_score: number | null;
  locale: string;
  cats: string | null;
  eligs: string | null;
  tags: string | null;
}

/**
 * Hydrate favorites by id (including ended events, which may no longer be on the live index).
 * GET /api/events/by-ids?ids=12,34,56   (max 60 numeric ids)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("ids") ?? "";
  const ids = [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{1,12}$/.test(s))
        .map((s) => Number(s))
        .filter((n) => Number.isSafeInteger(n) && n > 0),
    ),
  ].slice(0, MAX_IDS);

  if (ids.length === 0) {
    return NextResponse.json({ ok: true, items: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(`SELECT ${SELECT} FROM events e WHERE e.id IN (${placeholders}) AND e.is_active = 1 AND e.merged_into IS NULL`)
    .all(...ids) as unknown as Row[];

  const now = new Date();
  const items: LightEvent[] = rows
    .map((r) => {
      const st = computeStatus(r, now);
      const light: LightEvent = {
        id: r.id,
        slug: r.slug,
        title: r.title,
        title_alt: r.title_alt,
        summary: r.summary ? r.summary.slice(0, 280) : null,
        mode: r.mode as LightEvent["mode"],
        city: r.city,
        country: r.country,
        country_code: r.country_code,
        start_date: r.start_date,
        end_date: r.end_date,
        reg_deadline: r.reg_deadline,
        status: st.status,
        days_left: st.daysLeft,
        prize_cny: r.prize_cny,
        prize_raw: r.prize_raw,
        cost: r.cost as LightEvent["cost"],
        fee_amount: r.fee_amount,
        fee_currency: r.fee_currency,
        fee_cny: r.fee_cny,
        fee_per_team: r.fee_per_team,
        categories: r.cats ? r.cats.split(SEP) : [],
        cover_image: r.cover_image,
        organizer: r.organizer,
        source_count: r.source_count,
        quality_score: r.quality_score,
        eligibility: r.eligs ? r.eligs.split(SEP) : [],
        tags: r.tags ? r.tags.split(SEP) : [],
        locale: r.locale as LightEvent["locale"],
      };
      return light;
    })
    .sort((a, b) => {
      const ad = a.start_date ?? "9999-99-99";
      const bd = b.start_date ?? "9999-99-99";
      return ad.localeCompare(bd) || a.id - b.id;
    });

  return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "private, max-age=30" } });
}

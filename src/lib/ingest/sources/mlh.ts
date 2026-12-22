import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { isoDate } from "../../dates";
import type { Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "mlh",
  name: "MLH",
  kind: "html",
  homepage: "https://www.mlh.com/seasons/2027/events",
  fetchIntervalMinutes: 720,
  trustWeight: 0.9,
  robotsPolicy: "robots.txt allows all public pages. We read the season events page which embeds its structured event list as JSON (no login, single request per season).",
  adapterConfig: {
    seasons: [2027, 2026],
    pageUrl: "https://www.mlh.com/seasons/{season}/events",
  },
};

interface MlhEvent {
  id: string;
  slug: string;
  name: string;
  status?: string;
  startsAt?: string;
  endsAt?: string;
  dateRange?: string;
  url?: string;
  location?: string | null;
  formatType?: string;
  formatLabel?: string;
  backgroundUrl?: string | null;
  logoUrl?: string | null;
  websiteUrl?: string | null;
  region?: string | null;
  customFields?: { underserved_types?: string[]; hackathon_focus?: string[] } | null;
  venueAddress?: { city?: string; state?: string; country?: string } | null;
  organizationName?: string | null;
}

export async function fetchMlh(ctx: SourceContext): Promise<RecordDraft[]> {
  const out: RecordDraft[] = [];
  for (const season of SOURCE.adapterConfig.seasons as number[]) {
    const url = (SOURCE.adapterConfig.pageUrl as string).replace("{season}", String(season));
    let html: string;
    try {
      const res = await fetchText(SOURCE.id, url, { accept: "text/html, application/xhtml+xml" });
      html = res.text;
    } catch (e) {
      ctx.log(`mlh season ${season} failed: ${(e as Error).message}`);
      continue;
    }
    const props = extractPageProps(html);
    if (!props) {
      ctx.log(`mlh season ${season}: no embedded page props found (page layout changed?)`);
      continue;
    }
    const events = [...(props.upcomingEvents ?? []), ...(props.pastEvents ?? [])];
    ctx.log(`mlh season ${season}: ${(props.upcomingEvents ?? []).length} upcoming, ${(props.pastEvents ?? []).length} past`);
    for (const ev of events) out.push(mapMlh(ev, season, ctx.now));
  }
  return dedupe(out);
}

interface MlhPageProps {
  upcomingEvents?: MlhEvent[];
  pastEvents?: MlhEvent[];
}

/** The page ships a `<script data-page="app" type="application/json">` Inertia-style props blob. */
export function extractPageProps(html: string): MlhPageProps | null {
  const m = html.match(/<script[^>]*data-page="app"[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const blob = JSON.parse(m[1]) as { props?: MlhPageProps };
    return blob.props ?? null;
  } catch {
    return null;
  }
}

function mapMlh(e: MlhEvent, season: number, now: Date): RecordDraft {
  let mode: Mode = "unknown";
  const ft = (e.formatType ?? "").toLowerCase();
  if (ft === "digital" || ft === "online" || ft === "virtual") mode = "online";
  else if (ft === "physical" || ft === "in-person" || ft === "in_person" || ft === "irl") mode = "offline";
  else if (ft === "hybrid_physical" || ft === "hybrid" || ft === "mixed") mode = "hybrid";

  const va = e.venueAddress ?? null;
  const locationText = e.location ?? null;
  const geo = mode === "online" ? null : resolveLocation(locationText ?? [va?.city, va?.state, va?.country].filter(Boolean).join(", "));

  const startAt = e.startsAt ?? null;
  const endAt = e.endsAt ?? null;
  const slug = e.slug || e.id;
  const sourceUrl = `https://www.mlh.com/events/${slug}`;
  const focus = e.customFields?.hackathon_focus ?? [];
  const underserved = e.customFields?.underserved_types ?? [];
  const allLabels = [...focus, ...underserved];

  const eligibilityRawBits: string[] = [];
  if (focus.includes("Beginner")) eligibilityRawBits.push("Beginner friendly");
  if (underserved.length) eligibilityRawBits.push(underserved.join(", "));
  if (mode === "offline") eligibilityRawBits.push("In-person event");

  return {
    sourceId: SOURCE.id,
    externalId: e.id || slug,
    sourceUrl,
    applyUrl: e.websiteUrl || sourceUrl,
    title: e.name,
    summary: [locationText, e.formatLabel, ...allLabels].filter(Boolean).join(" · ") || null,
    description: [e.name, `MLH ${season} season member event`, locationText, e.formatLabel, ...allLabels].filter(Boolean).join("\n"),
    organizer: e.organizationName || null,
    startAt,
    endAt,
    startDate: startAt ? isoDate(new Date(startAt)) : null,
    endDate: endAt ? isoDate(new Date(endAt)) : null,
    // MLH does not publish a registration deadline in the listing.
    regDeadline: null,
    deadlineKind: "unknown",
    mode,
    cityZh: geo?.cityZh ?? null,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? (va?.state || null),
    country: geo?.country ?? null,
    countryCode: geo?.countryCode ?? (va?.country || null),
    continent: geo?.continent ?? null,
    venue: locationText || null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    prizeRaw: null,
    eligibilityRaw: eligibilityRawBits.join("; ") || null,
    cost: "free", // MLH member events are free to attend
    tracks: allLabels,
    tags: [...allLabels, e.region ?? "", "MLH"].filter(Boolean),
    coverImage: e.backgroundUrl || e.logoUrl || null,
    sourceStatusRaw: e.status ?? null,
    locale: "en",
    verifiedAt: now.toISOString(),
  };
}

function dedupe(recs: RecordDraft[]): RecordDraft[] {
  const seen = new Set<string>();
  const out: RecordDraft[] = [];
  for (const r of recs) {
    const key = r.externalId ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

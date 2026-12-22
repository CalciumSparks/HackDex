import type { SourceDef, NormalizedRecord } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { cleanText } from "../normalize";
import type { Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "devfolio",
  name: "Devfolio",
  kind: "html",
  homepage: "https://devfolio.co/hackathons",
  fetchIntervalMinutes: 360,
  trustWeight: 0.85,
  robotsPolicy: "robots.txt allows crawling for search tools (only listed AI-training bots are disallowed). Listing page read once; public JSON API used for detail enrichment with a 0.4s delay.",
  adapterConfig: {
    listingUrl: "https://devfolio.co/hackathons",
    detailApi: "https://api.devfolio.co/api/hackathons/{slug}",
    maxDetails: 40,
  },
};

interface DevfolioListingItem {
  uuid: string;
  slug: string;
  name: string;
  type?: string;
  starts_at?: string;
  ends_at?: string;
  is_online?: boolean;
  timezone?: string;
  participants_count?: number | null;
  themes?: { theme?: { name?: string } }[];
  settings?: {
    reg_ends_at?: string | null;
    reg_starts_at?: string | null;
    site?: string | null;
    featured_cover_img?: string | null;
    featured_cover_img_v2?: string | null;
    external_apply_url?: string | null;
  } | null;
}

interface DevfolioListing {
  open_hackathons?: DevfolioListingItem[];
  upcoming_hackathons?: DevfolioListingItem[];
  past_hackathons?: DevfolioListingItem[];
  featured_hackathons?: DevfolioListingItem[];
}

interface DevfolioDetail {
  name?: string;
  tagline?: string | null;
  desc?: string | null;
  team_min?: number | null;
  team_size?: number | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  location?: string | null;
  approx_participant?: number | null;
  is_university_hackathon?: boolean;
  verified?: boolean;
  hackathon_setting?: { logo?: string | null } | null;
}

export async function fetchDevfolio(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.listingUrl as string, { accept: "text/html" });
  const listing = extractListing(res.text);
  if (!listing) throw new Error("devfolio: could not find __NEXT_DATA__ listing payload");

  const items = dedupeBySlug([
    ...(listing.open_hackathons ?? []),
    ...(listing.upcoming_hackathons ?? []),
    ...(listing.featured_hackathons ?? []),
  ]);
  ctx.log(`devfolio listing: ${items.length} active events`);

  const drafts: RecordDraft[] = items.map((it) => mapListing(it, ctx.now));

  // Detail enrichment gives description, venue, team size. One polite request per event.
  const maxDetails = Number(SOURCE.adapterConfig.maxDetails ?? 40);
  for (let i = 0; i < items.length && i < maxDetails; i++) {
    const it = items[i];
    try {
      const r = await fetchText(SOURCE.id, (SOURCE.adapterConfig.detailApi as string).replace("{slug}", it.slug), {
        accept: "application/json",
        timeoutMs: 15000,
      });
      const d = JSON.parse(r.text) as DevfolioDetail;
      enrich(drafts[i], d);
    } catch (e) {
      ctx.log(`devfolio detail ${it.slug} failed: ${(e as Error).message}`);
    }
    await politeDelay(300);
  }
  return drafts;
}

export function extractListing(html: string): DevfolioListing | null {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]) as {
      props?: { pageProps?: { dehydratedState?: { queries?: { state?: { data?: DevfolioListing } }[] } } };
    };
    const queries = data.props?.pageProps?.dehydratedState?.queries ?? [];
    for (const q of queries) {
      const d = q.state?.data;
      if (d && (d.open_hackathons || d.upcoming_hackathons)) return d;
    }
    return null;
  } catch {
    return null;
  }
}

function mapListing(it: DevfolioListingItem, now: Date): RecordDraft {
  const mode: Mode = it.is_online === true ? "online" : it.is_online === false ? "offline" : "unknown";
  const startAt = toIso(it.starts_at);
  const endAt = toIso(it.ends_at);
  const regDeadline = toIso(it.settings?.reg_ends_at ?? null);
  const applyUrl = it.settings?.external_apply_url || it.settings?.site || `https://${it.slug}.devfolio.co/`;
  const themes = (it.themes ?? []).map((t) => t.theme?.name ?? "").filter(Boolean);
  const cover = it.settings?.featured_cover_img_v2 || it.settings?.featured_cover_img || null;
  const isZh = /[\u4e00-\u9fff]/.test(it.name);

  return {
    sourceId: SOURCE.id,
    externalId: it.uuid || it.slug,
    sourceUrl: `https://${it.slug}.devfolio.co/`,
    applyUrl,
    title: it.name,
    summary: [themes.join(" · "), it.participants_count ? `${it.participants_count} 人已报名` : null].filter(Boolean).join(" · ") || null,
    organizer: null,
    startAt,
    endAt,
    startDate: toDateOnly(startAt),
    endDate: toDateOnly(endAt),
    regDeadline,
    regStartAt: toIso(it.settings?.reg_starts_at ?? null),
    deadlineKind: regDeadline ? "registration" : "unknown",
    mode,
    cityZh: null,
    cityEn: null,
    region: null,
    country: null,
    countryCode: null,
    continent: null,
    venue: null,
    lat: null,
    lng: null,
    geoConfidence: 0,
    tracks: themes,
    tags: themes,
    participantsCount: it.participants_count ?? null,
    coverImage: cover,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

function enrich(draft: RecordDraft, d: DevfolioDetail): void {
  if (d.desc) {
    const text = cleanText(d.desc);
    if (text) {
      draft.description = text;
      if (!draft.summary) draft.summary = text.slice(0, 200);
    }
  }
  if (d.tagline && !draft.summary) draft.summary = d.tagline;

  if (d.team_min || d.team_size) {
    draft.teamMin = d.team_min ?? null;
    draft.teamMax = d.team_size ?? null;
    draft.teamRaw = `每队 ${d.team_min ?? 1}–${d.team_size ?? "?"} 人`;
  }

  // Location: prefer explicit venue text, fall back to city/state/country.
  const locParts = [d.location, d.city, d.state, d.country].filter(Boolean).join(", ");
  const mode = draft.mode ?? "unknown";
  if (mode === "offline" || mode === "hybrid" || (mode === "unknown" && locParts)) {
    const geo = resolveLocation(locParts);
    if (geo) {
      draft.cityZh = draft.cityZh ?? geo.cityZh;
      draft.cityEn = draft.cityEn ?? geo.cityEn;
      draft.region = draft.region ?? geo.region;
      draft.country = draft.country ?? geo.country;
      draft.countryCode = draft.countryCode ?? geo.countryCode;
      draft.continent = draft.continent ?? geo.continent;
      draft.lat = draft.lat ?? geo.lat;
      draft.lng = draft.lng ?? geo.lng;
      draft.geoConfidence = Math.max(draft.geoConfidence ?? 0, geo.confidence);
    }
    draft.venue = draft.venue ?? d.location ?? ([d.city, d.state, d.country].filter(Boolean).join(", ") || null);
    if (draft.mode === "unknown" && (d.location || d.city || d.country)) draft.mode = "offline";
  }
  if (d.is_university_hackathon) {
    draft.eligibilityRaw = [draft.eligibilityRaw, "University hackathon (students)"].filter(Boolean).join("; ") as string;
  }
  if (d.approx_participant && !draft.participantsCount) draft.participantsCount = d.approx_participant;
  if (!draft.coverImage && d.hackathon_setting?.logo) draft.coverImage = d.hackathon_setting.logo;
}

function dedupeBySlug(items: DevfolioListingItem[]): DevfolioListingItem[] {
  const seen = new Set<string>();
  const out: DevfolioListingItem[] = [];
  for (const it of items) {
    if (seen.has(it.slug)) continue;
    seen.add(it.slug);
    out.push(it);
  }
  return out;
}

export type { NormalizedRecord };

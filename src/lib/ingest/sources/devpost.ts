import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { resolveLocation } from "../../geo";
import { parseDevpostPeriod } from "../../dates";
import { parsePrizeText } from "../../money";
import type { Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "devpost",
  name: "Devpost",
  kind: "api",
  homepage: "https://devpost.com/hackathons",
  fetchIntervalMinutes: 360,
  trustWeight: 0.92,
  robotsPolicy: "robots.txt allows all (except listed AI-training crawlers). Public JSON listing endpoint; rate-limited to 1 req/s.",
  adapterConfig: {
    endpoints: [
      "https://devpost.com/api/hackathons?status=open&page={page}",
      "https://devpost.com/api/hackathons?status=upcoming&page={page}",
    ],
    maxPages: 14,
  },
};

interface DevpostHackathon {
  id: number;
  title: string;
  displayed_location?: { icon?: string; location?: string } | null;
  open_state?: string;
  thumbnail_url?: string | null;
  url?: string;
  submission_period_dates?: string | null;
  themes?: { id: number; name: string }[];
  prize_amount?: string | null;
  registrations_count?: number | null;
  organization_name?: string | null;
  invite_only?: boolean;
  winners_announced?: boolean;
}

interface DevpostResponse {
  hackathons: DevpostHackathon[];
  meta?: { total_count: number; per_page: number };
}

function inferMode(location: string | null | undefined): Mode {
  if (!location) return "unknown";
  const l = location.toLowerCase().trim();
  if (l === "online" || l === "global online virtual online" || l === "virtual" || l === "everywhere") return "online";
  if (/\bonline\b|virtual/.test(l)) {
    // "Santa Clara Convention Center + Online" → hybrid
    return "hybrid";
  }
  return "offline";
}

export async function fetchDevpost(ctx: SourceContext): Promise<RecordDraft[]> {
  const out: RecordDraft[] = [];
  const maxPages = Number(SOURCE.adapterConfig.maxPages ?? 14);
  for (const endpoint of SOURCE.adapterConfig.endpoints as string[]) {
    for (let page = 1; page <= maxPages; page++) {
      const url = endpoint.replace("{page}", String(page));
      let data: DevpostResponse;
      try {
        const res = await fetchText(SOURCE.id, url, { accept: "application/json" });
        data = JSON.parse(res.text) as DevpostResponse;
      } catch (e) {
        ctx.log(`devpost page ${page} failed: ${(e as Error).message}`);
        break;
      }
      const list = data.hackathons ?? [];
      if (list.length === 0) break;
      for (const h of list) out.push(mapDevpost(h, ctx.now));
      const total = data.meta?.total_count ?? 0;
      const per = data.meta?.per_page ?? list.length;
      if (page * per >= total) break;
      await politeDelay(250);
    }
  }
  return out;
}

function mapDevpost(h: DevpostHackathon, now: Date): RecordDraft {
  const locationText = h.displayed_location?.location ?? null;
  const mode = inferMode(locationText);
  const geo = mode === "online" ? null : resolveLocation(locationText);

  const period = parseDevpostPeriod(h.submission_period_dates);
  const prize = parsePrizeText(h.prize_amount ?? null, "USD");
  const themes = (h.themes ?? []).map((t) => t.name).filter(Boolean);
  const url = h.url ?? `https://devpost.com/software/${h.id}`;
  const thumb = h.thumbnail_url ? (h.thumbnail_url.startsWith("//") ? `https:${h.thumbnail_url}` : h.thumbnail_url) : null;

  const locBits: string[] = [];
  if (locationText) locBits.push(locationText);
  if (h.organization_name) locBits.push(`by ${h.organization_name}`);
  if (h.registrations_count) locBits.push(`${h.registrations_count.toLocaleString("en-US")} registered`);
  if (h.open_state) locBits.push(h.open_state);

  const summaryParts: string[] = [];
  if (h.organization_name) summaryParts.push(`${h.organization_name} 主办`);
  if (mode === "online") summaryParts.push("线上");
  else if (locationText) summaryParts.push(locationText);
  if (h.registrations_count) summaryParts.push(`${h.registrations_count} 人已报名`);
  if (themes.length) summaryParts.push(themes.join(" · "));

  return {
    sourceId: SOURCE.id,
    externalId: String(h.id),
    sourceUrl: url,
    applyUrl: url,
    title: h.title,
    summary: summaryParts.join(" · ") || null,
    description: locBits.join(" · ") + (themes.length ? `\nThemes: ${themes.join(", ")}` : ""),
    organizer: h.organization_name ?? null,
    startAt: period ? `${period.start}T00:00:00Z` : null,
    endAt: period ? `${period.end}T23:59:59Z` : null,
    startDate: period?.start ?? null,
    endDate: period?.end ?? null,
    // Devpost's period is the submission period; its end is the submission deadline.
    regDeadline: period ? `${period.end}T23:59:59Z` : null,
    deadlineKind: "submission",
    mode,
    cityZh: geo?.cityZh ?? null,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? null,
    country: geo?.country ?? null,
    countryCode: geo?.countryCode ?? null,
    continent: geo?.continent ?? null,
    venue: mode === "offline" || mode === "hybrid" ? locationText : null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    prizeRaw: prize.raw || null,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    eligibilityRaw:
      [h.invite_only ? "Invite only" : null, themes.includes("Beginner Friendly") ? "Beginner friendly" : null].filter(Boolean).join("; ") || null,
    cost: "free",
    tracks: themes,
    tags: [...themes, ...(h.open_state ? [h.open_state] : [])],
    participantsCount: h.registrations_count ?? null,
    coverImage: thumb,
    sourceStatusRaw: h.open_state ?? null,
    locale: /[\u4e00-\u9fff]/.test(h.title) ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

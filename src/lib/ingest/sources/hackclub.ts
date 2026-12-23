import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import type { Mode } from "../../taxonomy";

/**
 * Hack Club Hackathons — public JSON API of the Hack Club high-school hackathon directory
 * (a semi-structured community-maintained calendar: free-form venue city/country strings
 * plus latitude/longitude, no prize or deadline fields).
 */
export const SOURCE: SourceDef = {
  id: "hackclub",
  name: "Hack Club Hackathons",
  kind: "api",
  homepage: "https://hackathons.hackclub.com/",
  fetchIntervalMinutes: 720,
  trustWeight: 0.78,
  robotsPolicy: "Public JSON API used by the open-source site (upcoming feed, redirects to trailing slash); one request per run.",
  adapterConfig: {
    upcomingUrl: "https://hackathons.hackclub.com/api/events/upcoming",
    note: "Items: id, name, website, start, end, createdAt, logo, banner, city, state, country, countryCode, latitude, longitude, virtual, hybrid, mlhAssociated, hack_club_event, apac.",
  },
};

interface HcEvent {
  id: string;
  name: string;
  website?: string | null;
  start?: string | null;
  end?: string | null;
  createdAt?: string | null;
  logo?: string | null;
  banner?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  countryCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  virtual?: boolean | null;
  hybrid?: boolean | null;
  mlhAssociated?: boolean | null;
  hack_club_event?: boolean | null;
  apac?: boolean | null;
}

export async function fetchHackclub(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.upcomingUrl as string, { accept: "application/json" });
  let list: HcEvent[];
  try {
    list = JSON.parse(res.text) as HcEvent[];
  } catch (e) {
    throw new Error(`hackclub: invalid JSON (${(e as Error).message})`);
  }
  if (!Array.isArray(list)) throw new Error("hackclub: unexpected payload");
  ctx.log(`hackclub: ${list.length} upcoming events`);
  return list.filter((e) => e && e.id && e.name).map((e) => mapEvent(e, ctx.now));
}

function mapEvent(e: HcEvent, now: Date): RecordDraft {
  const startAt = toIso(e.start ?? null);
  const endAt = toIso(e.end ?? null);
  let mode: Mode = "unknown";
  if (e.virtual === true && e.hybrid === true) mode = "hybrid";
  else if (e.virtual === true) mode = "online";
  else if (e.virtual === false) mode = "offline";

  const placeText = [e.city, e.state, e.country].filter(Boolean).join(", ");
  const geo = mode === "online" ? null : resolveLocation(placeText);
  const lat = typeof e.latitude === "number" ? e.latitude : geo?.lat ?? null;
  const lng = typeof e.longitude === "number" ? e.longitude : geo?.lng ?? null;
  const hasCoords = typeof e.latitude === "number" && typeof e.longitude === "number";
  const site = (e.website ?? "").trim();
  const applyUrl = site && /^https?:\/\//i.test(site) ? site : `https://hackathons.hackclub.com/`;
  const cover = e.banner || e.logo || null;

  const tags: string[] = ["Hack Club"];
  if (e.mlhAssociated) tags.push("MLH");
  if (e.hack_club_event) tags.push("Hack Club Event");
  if (e.apac) tags.push("APAC");
  if (e.virtual) tags.push("Virtual");

  const isZh = /[\u4e00-\u9fff]/.test(e.name);
  return {
    sourceId: SOURCE.id,
    externalId: e.id,
    sourceUrl: `https://hackathons.hackclub.com/?id=${encodeURIComponent(e.id)}`,
    applyUrl,
    title: e.name,
    summary: [placeText || (e.virtual ? "线上" : "地点待定"), e.mlhAssociated ? "MLH 关联" : null].filter(Boolean).join(" · ") || null,
    description: [e.name, placeText, e.virtual ? "Virtual" : null, e.hybrid ? "Hybrid" : null].filter(Boolean).join(" — "),
    organizer: e.hack_club_event ? "Hack Club" : null,
    organizerUrl: e.hack_club_event ? "https://hackclub.com" : null,
    startAt,
    endAt,
    startDate: startAt ? toDateOnly(startAt) : null,
    endDate: endAt ? toDateOnly(endAt) : null,
    regDeadline: null,
    deadlineKind: "unknown",
    mode,
    cityZh: geo?.cityZh ?? null,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? e.state ?? null,
    country: geo?.country ?? e.country ?? null,
    countryCode: geo?.countryCode ?? (e.countryCode ? e.countryCode.toUpperCase() : null),
    continent: geo?.continent ?? null,
    venue: mode === "online" ? null : placeText || null,
    lat,
    lng,
    geoConfidence: hasCoords ? 0.95 : geo?.confidence ?? 0,
    coverImage: cover,
    eligibilityRaw: "High school & younger (Hack Club community) — 面向高中生及更年轻的创作者",
    cost: "free",
    tracks: tags.filter((t) => t !== "Hack Club"),
    tags,
    sourceStatusRaw: "upcoming",
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

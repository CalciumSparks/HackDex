import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { parsePrizeText } from "../../money";
import { decodeNextFlight, scanBalanced } from "../html";
import type { Mode } from "../../taxonomy";

/**
 * ETHGlobal — semi-structured source. The public `/events` page ships its full events
 * directory (hackathons, summits, meetups…) as a React-flight payload; we decode it and
 * keep only `type === "hackathon"` entries that are future, ongoing or recently finished.
 */
export const SOURCE: SourceDef = {
  id: "ethglobal",
  name: "ETHGlobal",
  kind: "html",
  homepage: "https://ethglobal.com/events",
  fetchIntervalMinutes: 720,
  trustWeight: 0.9,
  robotsPolicy: "robots.txt allows public pages; we read the public /events directory page once (embedded JSON, no login) and never touch authenticated areas.",
  adapterConfig: {
    eventsUrl: "https://ethglobal.com/events",
    note: "Flight payload `events:[{id,name,slug,type,medium,startTime,endTime,status,signupDeadline,website,...}]`; keep type=hackathon, drop finished older than N days.",
    keepFinishedDays: 7,
  },
};

interface EthEvent {
  id: number;
  name: string;
  slug: string;
  type?: string;
  medium?: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  signupDeadline?: string;
  website?: string | null;
  tagline?: string | null;
  description?: string | null;
  meta?: Record<string, unknown> | null;
  location?: string | { name?: string } | null;
  city?: string | { name?: string; countryCode?: string; country?: { name?: string } } | null;
  prizes?: unknown;
  prizePool?: unknown;
  prizePoolUSD?: number | string | null;
  prizePoolUsd?: number | string | null;
  totalPrize?: number | string | null;
  prize?: unknown;
}

function asText(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function prizeText(e: EthEvent): string | null {
  if (typeof e.prizePool === "string") return e.prizePool;
  if (typeof e.prizePoolUSD === "number") return "$" + e.prizePoolUSD;
  if (typeof e.prizePoolUsd === "number") return "$" + e.prizePoolUsd;
  if (typeof e.totalPrize === "number") return "$" + e.totalPrize;
  return null;
}

export function parseEthGlobalEvents(html: string): EthEvent[] {
  const flight = decodeNextFlight(html);
  if (!flight) return [];
  const anchor = flight.indexOf('"events":[');
  if (anchor < 0) return [];
  const start = flight.indexOf("[", anchor + 9);
  if (start < 0) return [];
  const scanned = scanBalanced(flight, start);
  if (!scanned || !Array.isArray(scanned.value)) return [];
  return (scanned.value as EthEvent[]).filter((e) => e && typeof e === "object" && typeof e.slug === "string" && typeof e.name === "string" && e.type === "hackathon");
}

export async function fetchEthGlobal(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.eventsUrl as string, { accept: "text/html" });
  const all = parseEthGlobalEvents(res.text);
  const nowMs = ctx.now.getTime();
  const keepFinishedMs = Number(SOURCE.adapterConfig.keepFinishedDays ?? 7) * 86_400_000;
  const kept = all.filter((e) => {
    if ((e.type ?? "").toLowerCase() !== "hackathon") return false;
    const end = Date.parse(e.endTime ?? e.startTime ?? "");
    if (Number.isFinite(end) && end < nowMs - keepFinishedMs) return false;
    return true;
  });
  ctx.log(`ethglobal: ${all.length} events in page payload, ${kept.length} hackathons active/recent`);
  return kept.map((e) => mapEvent(e, ctx.now));
}

function mapEvent(e: EthEvent, now: Date): RecordDraft {
  const startAt = toIso(e.startTime);
  const endAt = toIso(e.endTime);
  const regDeadline = toIso(e.signupDeadline ?? null);
  const medium = (e.medium ?? "").toLowerCase();
  const mode: Mode = medium === "virtual" || medium === "online" ? "online" : medium === "hybrid" ? "hybrid" : startAt ? "offline" : "unknown";
  // City may be a structured object ({name, country:{name}, countryCode}); fall back to the city named in the title.
  const cityObj = typeof e.city === "object" && e.city !== null ? e.city : null;
  const cityName = cityObj?.name ?? (typeof e.city === "string" ? e.city : null);
  const countryName = cityObj?.country?.name ?? null;
  const locationText = typeof e.location === "string" ? e.location : typeof e.location === "object" && e.location !== null ? (e.location.name ?? null) : null;
  const titleCity = e.name.replace(/^ETHGlobal\s+/i, "").replace(/\s+20\d\d$/, "");
  const placeText = [cityName ?? locationText ?? titleCity, countryName].filter(Boolean).join(", ");
  const geo = mode === "online" ? null : resolveLocation(placeText) ?? (cityObj?.countryCode ? resolveLocation(countryName ?? cityObj.countryCode) : null);
  const cover = `https://ethglobal.b-cdn.net/events/${e.slug}/images/default.jpg`;
  const prize = parsePrizeText(prizeText(e), "USD");
  const isZh = /[\u4e00-\u9fff]/.test(e.name);
  return {
    sourceId: SOURCE.id,
    externalId: String(e.id ?? e.slug),
    sourceUrl: `https://ethglobal.com/events/${e.slug}`,
    applyUrl: `https://ethglobal.com/events/${e.slug}`,
    title: e.name,
    summary: (asText(e.tagline) ?? asText(e.description))?.slice(0, 240) ?? null,
    description: (asText(e.description) ?? asText(e.tagline))?.slice(0, 3000) ?? null,
    organizer: "ETHGlobal",
    organizerUrl: "https://ethglobal.com",
    startAt,
    endAt,
    startDate: startAt ? toDateOnly(startAt) : null,
    endDate: endAt ? toDateOnly(endAt) : null,
    regDeadline,
    deadlineKind: regDeadline ? "registration" : "unknown",
    mode,
    cityZh: geo?.cityZh ?? null,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? null,
    country: geo?.country ?? null,
    countryCode: geo?.countryCode ?? (cityObj?.countryCode ? String(cityObj.countryCode).toUpperCase() : null),
    continent: geo?.continent ?? null,
    venue: mode === "online" ? null : (locationText ?? cityName),
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    prizeRaw: prize.raw || null,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    tracks: ["Web3", "Ethereum"],
    tags: ["Web3", "Ethereum", "ETHGlobal"],
    coverImage: cover,
    sourceStatusRaw: e.status ?? null,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

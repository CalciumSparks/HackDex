import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay, checkRobotsAllowed } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso } from "../../dates";
import { parsePrizeText } from "../../money";
import { cleanText } from "../normalize";
import type { Mode } from "../../taxonomy";

/**
 * Hackathon Radar (hackathonradar.com) — a cross-platform hackathon database that
 * merges ~40 sources (Devpost, Devfolio, Luma, DORA, HackerEarth, Unstop, ...)
 * plus manual entries, with enriched fields (prize pool, geo, participant count).
 *
 * Surface: the public directory `GET /database?upcoming=true&page=N` (robots.txt
 * allows `/` and only disallows `/api/`, `/r/`, `/tools/r/`). The page is a Next.js
 * App Router page whose RSC flight embeds the result list as
 * `hackathonsData: { data: [...], pagination: { page, limit, total, totalPages, hasNext } }`
 * (25 per page). We read the first pages and keep records from other platforms;
 * the dedupe layer merges them with the original Devpost/Devfolio/DORA records.
 */
export const SOURCE: SourceDef = {
  id: "hackathonradar",
  name: "Hackathon Radar",
  kind: "html",
  homepage: "https://www.hackathonradar.com/database",
  fetchIntervalMinutes: 720,
  trustWeight: 0.72,
  robotsPolicy:
    "robots.txt allows `/` and disallows only `/api/`, `/api-keys/`, `/r/`, `/tools/r/` (API needs a bearer key and is not crawled). We read the public `/database?upcoming=true&page=N` HTML pages (1 req per page, 0.6s apart, at most 8 pages, 250KB–450KB each).",
  adapterConfig: {
    databaseUrl: "https://www.hackathonradar.com/database?upcoming=true&page={page}",
    maxPages: 8,
    quickPages: 2,
    pageDelayMs: 600,
    note: "Flight payload `hackathonsData.data[]` carries id/slug/title/start_at/end_at/type/prize_pool/prize_currency/city/country/lat/lng/participant_count/categories/student_only/registration_url. Multi-source duplicates are expected and resolved by the dedupe layer.",
  },
};

interface HrEvent {
  id: string;
  slug: string;
  source?: string | null;
  title: string;
  start_at?: string | null;
  end_at?: string | null;
  timezone?: string | null;
  categories?: string[] | null;
  type?: string | null;
  prize_pool?: number | null;
  prize_currency?: string | null;
  venue_name?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  lat?: number | null;
  lng?: number | null;
  website_url?: string | null;
  registration_url?: string | null;
  cash_prizes?: boolean | null;
  student_only?: boolean | null;
  open_until_solved?: boolean | null;
  listing_kind?: string | null;
  participant_count?: number | null;
  description?: string | null;
  description_plain_text?: string | null;
  language?: string | null;
  data_quality_score?: number | null;
  travel_support?: string | null;
}

interface HrPagination {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  hasNext?: boolean;
}

export async function fetchHackathonRadar(ctx: SourceContext): Promise<RecordDraft[]> {
  const allowed = await checkRobotsAllowed("https://www.hackathonradar.com", "/database");
  if (!allowed) throw new Error("hackathonradar: robots.txt disallows /database");
  const urlTpl = SOURCE.adapterConfig.databaseUrl as string;
  const maxPages = ctx.quick ? Number(SOURCE.adapterConfig.quickPages ?? 2) : Number(SOURCE.adapterConfig.maxPages ?? 8);
  const delayMs = Number(SOURCE.adapterConfig.pageDelayMs ?? 600);
  const nowMs = ctx.now.getTime();
  const out: RecordDraft[] = [];
  const seen = new Set<string>();
  let totalPages = maxPages;

  for (let page = 1; page <= Math.min(maxPages, totalPages); page++) {
    const url = urlTpl.replace("{page}", String(page));
    const res = await fetchText(SOURCE.id, url, { accept: "text/html", timeoutMs: 60000 });
    const parsed = extractRadarPage(res.text);
    if (!parsed) {
      ctx.log(`hackathonradar page ${page}: payload incomplete/unparseable, stopping`);
      break;
    }
    if (typeof parsed.pagination?.totalPages === "number") totalPages = Math.min(maxPages, parsed.pagination.totalPages);
    if (parsed.events.length === 0) break;
    for (const e of parsed.events) {
      if (!e.id || !e.title || seen.has(e.id)) continue;
      seen.add(e.id);
      // Keep events that end now or later; far-future / past rows are dropped.
      const endMs = Date.parse(e.end_at ?? e.start_at ?? "") || 0;
      if (endMs && endMs < nowMs - 86_400_000) continue;
      out.push(mapRadarEvent(e, ctx.now));
    }
    if (parsed.pagination?.hasNext === false) break;
    if (page < Math.min(maxPages, totalPages)) await politeDelay(delayMs);
  }
  ctx.log(`hackathonradar: ${out.length} upcoming events from ${Math.min(maxPages, totalPages)} page(s)`);
  return out;
}

/** Decode Next.js RSC flight chunks from an HTML page. */
export function decodeFlight(html: string): string {
  const marker = 'self.__next_f.push([1,"';
  let out = "";
  let pos = 0;
  while (true) {
    const i = html.indexOf(marker, pos);
    if (i === -1) break;
    let k = i + marker.length;
    const start = k;
    let esc = false;
    while (k < html.length) {
      const c = html[k];
      if (esc) {
        esc = false;
        k++;
        continue;
      }
      if (c === "\\") {
        esc = true;
        k++;
        continue;
      }
      if (c === '"') break;
      k++;
    }
    try {
      out += JSON.parse(`"${html.slice(start, k)}"`) as string;
    } catch {
      /* skip malformed chunk */
    }
    pos = k + 1;
  }
  return out;
}

/** Scan a balanced JSON array starting at `[`. */
function scanArray(s: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) return s.slice(start, k + 1);
    }
  }
  return null;
}

/** Extract the embedded `hackathonsData` list + pagination from a /database page. */
export function extractRadarPage(html: string): { events: HrEvent[]; pagination: HrPagination | null } | null {
  const flight = decodeFlight(html);
  const key = '"hackathonsData":{"data":[';
  const ki = flight.indexOf(key);
  if (ki === -1) return null;
  const arrStart = flight.indexOf("[", ki);
  if (arrStart === -1) return null;
  const arrText = scanArray(flight, arrStart);
  if (!arrText) return null;
  let events: HrEvent[];
  try {
    events = JSON.parse(arrText) as HrEvent[];
  } catch {
    return null;
  }
  let pagination: HrPagination | null = null;
  const pm = flight.slice(arrStart + arrText.length, arrStart + arrText.length + 240).match(/"pagination":(\{[^}]+\})/);
  if (pm) {
    try {
      pagination = JSON.parse(pm[1]) as HrPagination;
    } catch {
      pagination = null;
    }
  }
  return { events, pagination };
}

const VENUE_SUFFIX_RE = /\b(convention center|conference|college|university|institute|institute of technology|campus|hall|auditorium|grounds?|campus|office|building|centre|center)\b/i;

function mapType(t: string | null | undefined): Mode {
  const v = (t ?? "").toLowerCase();
  if (v === "online") return "online";
  if (v === "in-person" || v === "offline" || v === "in person") return "offline";
  if (v === "hybrid") return "hybrid";
  return "unknown";
}

/** Radar currency strings are messy: "₹" and "INR" (INR), "$$" and "USD" (USD), "USDT", ISO codes. */
export function normalizeRadarCurrency(c: string | null | undefined): string | null {
  const v = (c ?? "").trim();
  if (!v) return null;
  if (v === "₹" || /^rs\.?$/i.test(v) || v === "INR") return "INR";
  if (v === "$$" || v === "$" || /^usd$/i.test(v) || v === "US$") return "USD";
  if (v === "€" || /^eur$/i.test(v)) return "EUR";
  if (v === "£" || /^gbp$/i.test(v)) return "GBP";
  if (v === "¥" || v === "CNY" || v === "RMB") return "CNY";
  if (/^[A-Z]{3,4}$/.test(v)) return v;
  return null;
}

const TRACKING_RE = /^(utm_[a-z0-9_]*|ref|referrer|referral|aff|fbclid|gclid|mc_cid|mc_eid)$/i;

function stripTrackingUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) if (TRACKING_RE.test(k)) u.searchParams.delete(k);
    return u.toString().replace(/\?$/, "");
  } catch {
    return raw;
  }
}

function mapRadarEvent(e: HrEvent, now: Date): RecordDraft {
  const startAt = toIso(e.start_at);
  const endAt = toIso(e.end_at);
  const startDate = e.start_at ? e.start_at.slice(0, 10) : null;
  const endDate = e.end_at ? e.end_at.slice(0, 10) : null;
  const mode = mapType(e.type);

  // Location: the source gives city/country/lat/lng directly. `city` is sometimes a campus name
  // ("KSR Kalvi Nagar", "Chaitanya Bharat") — drop venue-like strings from the city field.
  const rawCity = e.city?.trim() || null;
  const cityUsable = rawCity && !VENUE_SUFFIX_RE.test(rawCity) ? rawCity : null;
  const placeText = [cityUsable, e.country].filter(Boolean).join(", ") || e.country || null;
  const geo = mode === "online" ? null : resolveLocation(placeText);
  let lat: number | null = null;
  let lng: number | null = null;
  let geoConfidence = 0;
  if (mode !== "online") {
    if (typeof e.lat === "number" && typeof e.lng === "number" && Number.isFinite(e.lat) && Number.isFinite(e.lng)) {
      lat = e.lat;
      lng = e.lng;
      geoConfidence = 0.9;
    } else if (geo && geo.lat !== null && geo.lng !== null) {
      lat = geo.lat;
      lng = geo.lng;
      geoConfidence = geo.confidence;
    }
  }

  // Description: `description` is real prose on ~1/3 of rows; the rest carry a placeholder like "$57".
  const rawDesc = e.description_plain_text?.trim() || e.description?.trim() || "";
  const desc = rawDesc && !/^\$[0-9a-f]{1,4}$/i.test(rawDesc) ? cleanText(rawDesc) : null;
  const summary = desc ? (desc.length > 280 ? `${desc.slice(0, 279).trimEnd()}…` : desc) : null;

  const cur = normalizeRadarCurrency(e.prize_currency);
  const hasPrize = typeof e.prize_pool === "number" && e.prize_pool > 0 && cur !== null;
  const prizeRaw = hasPrize ? `${e.prize_pool} ${cur}` : null;
  const prize = hasPrize ? parsePrizeText(prizeRaw, cur) : { raw: "", amount: null, currency: null, cny: null };

  const categories = (e.categories ?? []).filter((c) => typeof c === "string" && c.trim()).map((c) => c.trim());
  const elBits: string[] = [];
  if (e.student_only) elBits.push("Students only");
  if (e.travel_support && e.travel_support !== "Unknown") elBits.push(`Travel support: ${e.travel_support}`);
  const eligibilityRaw = elBits.join("; ") || null;

  const applyUrl = stripTrackingUrl(e.registration_url) || stripTrackingUrl(e.website_url) || null;
  const isZh = /[\u4e00-\u9fff]/.test(e.title);
  const canonical = `https://www.hackathonradar.com/database/hackathon/${e.slug}`;

  return {
    sourceId: SOURCE.id,
    externalId: e.id,
    sourceUrl: canonical,
    applyUrl,
    title: e.title,
    titleAlt: null,
    summary,
    description: desc ? desc.slice(0, 4000) : null,
    organizer: null,
    organizerUrl: null,
    startAt,
    endAt,
    startDate,
    endDate,
    // The listing has no separate registration deadline; the event end is the submission deadline.
    regDeadline: endAt,
    deadlineKind: endAt ? "submission" : "unknown",
    mode,
    cityZh: geo?.cityZh ?? cityUsable,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? null,
    country: geo?.country ?? e.country ?? null,
    countryCode: geo?.countryCode ?? null,
    continent: geo?.continent ?? null,
    venue: mode === "online" ? null : e.venue_name?.trim() || e.address?.trim() || rawCity || null,
    lat: mode === "online" ? null : lat,
    lng: mode === "online" ? null : lng,
    geoConfidence: mode === "online" ? 0 : geoConfidence,
    prizeRaw,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    tracks: categories,
    tags: [...categories, "Hackathon Radar"],
    participantsCount: typeof e.participant_count === "number" ? e.participant_count : null,
    coverImage: null,
    sourceStatusRaw: [e.source ? `via ${e.source}` : null, e.listing_kind, e.open_until_solved ? "open until solved" : null].filter(Boolean).join(" / ") || null,
    eligibilityRaw,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

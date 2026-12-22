import type { SourceDef, NormalizedRecord } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { parsePrizeText } from "../../money";
import { cleanText } from "../normalize";
import type { Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "hackertrip",
  name: "HackerTrip",
  kind: "html",
  homepage: "https://hackertrip.space/",
  fetchIntervalMinutes: 720,
  trustWeight: 0.8,
  robotsPolicy: "robots.txt allows all pages except /api/. We read the public home page once: it embeds its initial hackathon list (72 events, Chinese-first coverage of domestic + overseas events) as structured JSON. No API access.",
  adapterConfig: {
    homeUrl: "https://hackertrip.space/",
    note: "Home page flight payload contains `initialHackathons` with id/name/dates/deadline/mode/location/prizePool/host/summary/tracks/amap coordinates.",
  },
};

interface HtItem {
  id: string;
  name: string;
  coverImage?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  registrationDeadline?: string | null;
  mode?: string | null;
  location?: string | null;
  prizePool?: string | null;
  participantCount?: number | null;
  isLive?: boolean;
  preview?: {
    links?: { address?: string; venueName?: string; venueLine?: string; map?: string | null; apply?: string | null };
    host?: string | null;
    hosts?: { name?: string; role?: string }[];
    tracks?: string[];
    summary?: string;
  } | null;
  searchText?: string;
}

export async function fetchHackertrip(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.homeUrl as string, { accept: "text/html" });
  const items = extractInitialHackathons(res.text);
  if (items.length === 0) throw new Error("hackertrip: no initialHackathons found in home page payload");
  ctx.log(`hackertrip home: ${items.length} events`);
  return items.map((it) => mapItem(it, ctx.now));
}

/** Decode the Next.js RSC flight payload and pull every `{"id":"ht-...}` object out of it. */
export function extractInitialHackathons(html: string): HtItem[] {
  const pushes = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)].map((m) => {
    try {
      return JSON.parse(`"${m[1]}"`) as string;
    } catch {
      return "";
    }
  });
  const flight = pushes.join("");
  const out: HtItem[] = [];
  let i = 0;
  while ((i = flight.indexOf('{"id":"ht-', i)) !== -1) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let k = i; k < flight.length; k++) {
      const c = flight[k];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          end = k;
          break;
        }
      }
    }
    if (end < 0) break;
    try {
      const obj = JSON.parse(flight.slice(i, end + 1)) as HtItem;
      if (obj.id && obj.name && typeof obj.prizePool === "string") out.push(obj);
    } catch {
      /* skip malformed */
    }
    i = end + 1;
  }
  // Dedupe by id (an object with more preview data wins)
  const map = new Map<string, HtItem>();
  for (const o of out) {
    const prev = map.get(o.id);
    if (!prev || JSON.stringify(o).length > JSON.stringify(prev).length) map.set(o.id, o);
  }
  return [...map.values()];
}

function mapMode(m: string | null | undefined, loc: string | null | undefined): Mode {
  const v = (m ?? "").toLowerCase();
  if (v === "online") return "online";
  if (v === "offline" || v === "in-person" || v === "physical") return "offline";
  if (v === "hybrid") return "hybrid";
  const l = (loc ?? "").toLowerCase();
  if (/线上|online/.test(l) && !/线下|offline/.test(l)) return "online";
  return "unknown";
}

function mapItem(it: HtItem, now: Date): RecordDraft {
  const startAt = toIso(it.startDate);
  const endAt = toIso(it.endDate);
  const regDeadline = toIso(it.registrationDeadline);
  const mode = mapMode(it.mode, it.location);
  const links = it.preview?.links ?? {};

  // Coordinates: prefer the amap marker URL in the preview (well-sourced by hackertrip), else our geo table.
  let lat: number | null = null;
  let lng: number | null = null;
  let geoConfidence = 0;
  const mapUrl = links.map ?? "";
  const mm = mapUrl.match(/position=(-?[\d.]+),(-?[\d.]+)/);
  if (mm) {
    lng = parseFloat(mm[1]);
    lat = parseFloat(mm[2]);
    geoConfidence = 0.95;
  }

  const placeText = [links.address, links.venueName, it.location].filter(Boolean).join(", ");
  const geo = resolveLocation(placeText || it.location || null);
  if (lat === null && geo && mode !== "online") {
    lat = geo.lat;
    lng = geo.lng;
    geoConfidence = geo.confidence;
  }

  const hosts = it.preview?.hosts ?? [];
  const organizer = hosts.find((h) => (h.role ?? "").toLowerCase().includes("host"))?.name || it.preview?.host || hosts[0]?.name || null;

  const prize = parsePrizeText(it.prizePool ?? null, "CNY");
  const tracks = (it.preview?.tracks ?? []).map((t) => t.trim()).filter(Boolean);
  const summary = it.preview?.summary ? cleanText(it.preview.summary) ?? null : null;
  const isZh = /[\u4e00-\u9fff]/.test(it.name);

  const applyUrl = links.apply ?? null;
  // Do not keep hackertrip's own UTM-tagged links as the canonical apply URL.
  const cleanApply = applyUrl ? applyUrl.replace(/([?&])utm_source=hackertrip[^#]*/, "$1").replace(/[?&]$/, "") : null;

  return {
    sourceId: SOURCE.id,
    externalId: it.id,
    sourceUrl: `https://hackertrip.space/hackathon/${it.id}`,
    applyUrl: cleanApply || `https://hackertrip.space/hackathon/${it.id}`,
    title: it.name,
    summary,
    description: summary,
    organizer,
    organizerUrl: null,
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
    countryCode: geo?.countryCode ?? null,
    continent: geo?.continent ?? null,
    venue: mode === "online" ? null : placeText || it.location || null,
    lat,
    lng,
    geoConfidence,
    prizeRaw: it.prizePool ? cleanText(it.prizePool) : null,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    tracks,
    tags: ["HackerTrip"],
    participantsCount: it.participantCount ?? null,
    coverImage: it.coverImage ?? null,
    sourceStatusRaw: it.isLive ? "live" : null,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

export type { NormalizedRecord };

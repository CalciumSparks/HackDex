import type { SourceDef, NormalizedRecord } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { cleanText } from "../normalize";
import type { Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "hackathonweekly",
  name: "HackathonWeekly",
  kind: "api",
  homepage: "https://hackathonweekly.com/events",
  fetchIntervalMinutes: 720,
  trustWeight: 0.65,
  robotsPolicy: "robots.txt allows all. Public read-only events endpoint (JSON) backing the community events calendar; small volume.",
  adapterConfig: {
    eventsUrl: "https://hackathonweekly.com/api/events?limit=50",
    note: "Community calendar (HackathonWeekly 周周黑客松). Events are mostly community-run; external registration links are kept.",
  },
};

interface HwEvent {
  id: string;
  shortId?: string;
  title: string;
  shortDescription?: string | null;
  richContent?: string | null;
  type?: string;
  status?: string;
  startTime?: string | null;
  endTime?: string | null;
  timezone?: string | null;
  isOnline?: boolean | null;
  address?: string | null;
  onlineUrl?: string | null;
  isExternalEvent?: boolean;
  externalUrl?: string | null;
  registrationDeadline?: string | null;
  registrationOpen?: boolean | null;
  coverImage?: string | null;
  tags?: string[];
  organization?: { name?: string | null } | null;
  organizer?: { name?: string | null } | null;
}

export async function fetchHackathonWeekly(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.eventsUrl as string, { accept: "application/json" });
  const data = JSON.parse(res.text) as { success?: boolean; data?: { events?: HwEvent[] } };
  const events = data.data?.events ?? [];
  ctx.log(`hackathonweekly: ${events.length} events`);
  return events.filter((e) => e.title && (!e.status || e.status === "PUBLISHED")).map((e) => mapEvent(e, ctx.now));
}

function mapEvent(e: HwEvent, now: Date): RecordDraft {
  const startAt = toIso(e.startTime);
  const endAt = toIso(e.endTime);
  const regDeadline = toIso(e.registrationDeadline);
  const mode: Mode = e.isOnline === true ? "online" : e.isOnline === false ? "offline" : "unknown";
  const geo = mode === "online" ? null : resolveLocation(e.address ?? null);
  const desc = cleanText(e.richContent ?? null);
  const isZh = /[\u4e00-\u9fff]/.test(e.title);
  const shortId = e.shortId || e.id;
  const url = `https://hackathonweekly.com/events/${shortId}`;

  return {
    sourceId: SOURCE.id,
    externalId: e.id,
    sourceUrl: url,
    applyUrl: e.externalUrl || e.onlineUrl || url,
    title: e.title,
    summary: e.shortDescription ? cleanText(e.shortDescription) : null,
    description: desc ? desc.slice(0, 4000) : null,
    organizer: e.organization?.name || e.organizer?.name || "HackathonWeekly",
    organizerUrl: "https://hackathonweekly.com/",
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
    venue: mode === "online" ? null : e.address || null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    tracks: e.tags ?? [],
    tags: [...(e.tags ?? []), "HackathonWeekly"],
    coverImage: e.coverImage ?? null,
    sourceStatusRaw: e.status ?? null,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

export type { NormalizedRecord };

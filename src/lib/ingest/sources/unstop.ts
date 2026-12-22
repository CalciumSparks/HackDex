import type { SourceDef, NormalizedRecord } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { cleanText, inferTeam } from "../normalize";
import { sumUnstopPrizes, parsePrizeText, toCny } from "../../money";
import type { EligibilityKey, Mode } from "../../taxonomy";

export const SOURCE: SourceDef = {
  id: "unstop",
  name: "Unstop",
  kind: "api",
  homepage: "https://unstop.com/hackathons",
  fetchIntervalMinutes: 360,
  trustWeight: 0.72,
  robotsPolicy: "robots.txt explicitly allows /api/public/*. Public JSON search endpoint, sorted by end date; stops paging once results are in the past.",
  adapterConfig: {
    searchUrl:
      "https://unstop.com/api/public/opportunity/search-result?opportunity=hackathons&page={page}&per_page=50&sort=end_date",
    maxPages: 10,
    /** Stop after this many consecutive pages whose records are all past. */
    stopAfterEmptyPages: 1,
  },
};

interface UnstopItem {
  id: number;
  title: string;
  public_url?: string;
  seo_url?: string;
  short_url?: string;
  subtype?: string;
  status?: string;
  regn_open?: number;
  region?: string | null;
  details?: string | null;
  updated_at?: string | null;
  organisation?: { name?: string; logoUrl2?: string | null; public_url?: string; id?: number } | null;
  logoUrl2?: string | null;
  logoUrl?: string | null;
  thumb?: string | null;
  prizes?: unknown;
  filters?: { id?: number; name?: string }[];
  required_skills?: { skill_name?: string }[];
  address_with_country_logo?: {
    address?: string | null;
    city?: string | null;
    state?: string | null;
    country?: { name?: string; alpha_2?: string; iso?: string } | null;
  } | null;
  end_date?: string | null;
  approved_date?: string | null;
  registerCount?: number | null;
  regnRequirements?: {
    start_regn_dt?: string | null;
    end_regn_dt?: string | null;
    min_team_size?: number | null;
    max_team_size?: number | null;
    eligibility?: string | null;
    reg_status?: string | null;
    remain_days?: string | null;
    work_location_type?: string | null;
  } | null;
  locations?: unknown[];
}

interface UnstopSearchResponse {
  status?: boolean;
  data?: { data?: UnstopItem[]; total?: number; last_page?: number };
}

function toMode(region: string | null | undefined, locType?: string | null): Mode {
  const r = (region ?? "").toLowerCase();
  if (r === "online") return "online";
  if (r === "offline") return "offline";
  if (r === "hybrid") return "hybrid";
  const lt = (locType ?? "").toLowerCase();
  if (lt === "online") return "online";
  if (lt === "offline" || lt === "city") return lt === "offline" ? "offline" : "unknown";
  return "unknown";
}

function toEligibility(item: UnstopItem): { keys: EligibilityKey[]; raw: string | null } {
  const keys = new Set<EligibilityKey>();
  const rawBits: string[] = [];
  const filters = (item.filters ?? []).map((f) => f.name ?? "").filter(Boolean);
  for (const f of filters) rawBits.push(f);

  let sector: string[] = [];
  const eligStr = item.regnRequirements?.eligibility;
  if (eligStr && typeof eligStr === "string") {
    try {
      const j = JSON.parse(eligStr) as { sector?: string[] };
      sector = Array.isArray(j.sector) ? j.sector : [];
    } catch {
      /* ignore malformed */
    }
  }
  const sectors = sector.map((s) => s.toLowerCase());
  const filterText = filters.join(" ").toLowerCase();
  if (sectors.includes("students") || /students|undergraduate|postgraduate|engineering students/.test(filterText)) keys.add("students");
  if (sectors.includes("school") || /school students/.test(filterText)) keys.add("high_school");
  if (sectors.includes("corporates") || sectors.includes("fresher") || /experienced professionals|fresher/.test(filterText)) keys.add("professionals");
  if (keys.size === 0 || filters.includes("All") || /^all$/i.test(filters[0] ?? "")) {
    if (keys.size === 0) keys.add("open");
  }
  const raw = rawBits.length ? `Unstop eligibility: ${rawBits.join(" + ")}` : null;
  return { keys: [...keys], raw };
}

export async function fetchUnstop(ctx: SourceContext): Promise<RecordDraft[]> {
  const out: RecordDraft[] = [];
  const maxPages = Number(SOURCE.adapterConfig.maxPages ?? 10);
  const nowMs = ctx.now.getTime();
  const DAY = 86_400_000;
  let emptyStreak = 0;

  for (let page = 1; page <= maxPages; page++) {
    const url = (SOURCE.adapterConfig.searchUrl as string).replace("{page}", String(page));
    let data: UnstopSearchResponse;
    try {
      const res = await fetchText(SOURCE.id, url, { accept: "application/json", timeoutMs: 40000 });
      data = JSON.parse(res.text) as UnstopSearchResponse;
    } catch (e) {
      ctx.log(`unstop page ${page} failed: ${(e as Error).message}`);
      break;
    }
    const items = data.data?.data ?? [];
    if (items.length === 0) break;

    let liveOnPage = 0;
    for (const it of items) {
      const regEnd = Date.parse(it.regnRequirements?.end_regn_dt ?? "");
      const end = Date.parse(it.end_date ?? "");
      const isLive = (Number.isFinite(regEnd) && regEnd > nowMs - DAY) || (Number.isFinite(end) && end > nowMs - DAY);
      if (isLive) liveOnPage++;
      out.push(mapItem(it, ctx.now));
    }
    const lastPage = data.data?.last_page ?? maxPages;
    if (liveOnPage === 0) emptyStreak++;
    else emptyStreak = 0;
    if (emptyStreak >= 1) break; // results are end-date sorted: once a whole page is past, stop
    if (page >= lastPage) break;
    await politeDelay(350);
  }
  return out;
}

function mapItem(it: UnstopItem, now: Date): RecordDraft {
  const startAt = toIso(it.regnRequirements?.start_regn_dt ?? null);
  const regEndRaw = it.regnRequirements?.end_regn_dt ?? null;
  const regDeadline = toIso(regEndRaw);
  const endDateRaw = it.end_date ?? null;
  const endAt = toIso(endDateRaw);

  // `end_date` is the event end; when it equals the registration deadline the source only
  // publishes one date, so we avoid duplicating the end date and only keep the deadline.
  let startDate = startAt ? toDateOnly(startAt) : null;
  const endDate = toDateOnly(endAt);
  const sameDay = endDate && regDeadline && toDateOnly(regDeadline) === endDate;
  // Registration start is often "today-ish" placeholder (approved date); treat as reg start only if before deadline.
  const regStartAt = startAt && regDeadline && toIso(startAt)! < regDeadline ? startAt : null;

  const mode = toMode(it.region, it.regnRequirements?.work_location_type);
  const addr = it.address_with_country_logo;
  const countryName = addr?.country?.name ?? null;
  const locParts = [addr?.city, addr?.state, countryName].filter(Boolean).join(", ");
  const geo = mode === "online" ? null : resolveLocation(locParts || null);
  const locationHints = [addr?.address, addr?.city, countryName].filter(Boolean).join(", ");

  const prizes = it.prizes as Record<string, unknown>[] | undefined;
  const cash = sumUnstopPrizes(prizes);
  let prizeRaw: string | null = null;
  let prizeParsed = { amount: null as number | null, currency: null as string | null, cny: null as number | null };
  const hasKindPrizes = Array.isArray(prizes) && prizes.some((p) => String(p?.prize_type ?? "").toLowerCase() === "kind");
  if (cash.amount && cash.amount > 0) {
    const cur = cash.currency ?? "INR";
    prizeRaw = `₹ ${cash.amount.toLocaleString("en-IN")}${hasKindPrizes ? " + 非现金奖品" : ""}`;
    if (cur !== "INR") prizeRaw = `${cur} ${cash.amount.toLocaleString("en-US")}${hasKindPrizes ? " + 非现金奖品" : ""}`;
    prizeParsed = { amount: cash.amount, currency: cur, cny: toCny(cash.amount, cur) };
  } else if (hasKindPrizes) {
    // non-cash only: keep it descriptive, no CNY value
    prizeRaw = parsePrizeText(null).raw || null;
    prizeRaw = "非现金奖品（证书 / 周边 / 服务额度等）";
  }

  const description = cleanText(it.details ?? null);
  const firstPara = description ? description.split("\n").find((l) => l.trim().length > 24 && !/^•/.test(l.trim())) ?? description.split("\n")[0] : null;
  const el = toEligibility(it);
  const teamFromReqs =
    it.regnRequirements?.min_team_size || it.regnRequirements?.max_team_size
      ? {
          min: it.regnRequirements.min_team_size ?? null,
          max: it.regnRequirements.max_team_size ?? null,
          raw: `每队 ${it.regnRequirements.min_team_size ?? 1}–${it.regnRequirements.max_team_size ?? "?"} 人`,
        }
      : null;
  const team = teamFromReqs ?? (description ? inferTeam(description) : { min: null, max: null, raw: null });

  const skills = (it.required_skills ?? []).map((s) => s.skill_name ?? "").filter(Boolean);
  const subtype = it.subtype ?? null;
  const subtypeLabel =
    subtype === "online_coding_challenge" ? "Online Coding Challenge" : subtype === "innovation_challenge" ? "Innovation Challenge" : subtype === "hackathons" ? "Hackathon" : subtype ?? "";
  const tags = [...skills, subtypeLabel, "Unstop"].filter(Boolean);

  const isZh = /[\u4e00-\u9fff]/.test(it.title);
  const publicUrl = it.seo_url || (it.public_url ? `https://unstop.com/${it.public_url}` : it.short_url || `https://unstop.com/hackathons/${it.id}`);

  const summaryBits: string[] = [];
  if (it.organisation?.name) summaryBits.push(it.organisation.name);
  summaryBits.push(mode === "online" ? "线上" : mode === "offline" ? addr?.city || countryName || "线下" : mode === "hybrid" ? "线上 + 线下" : "");
  if (it.registerCount) summaryBits.push(`${it.registerCount} 人报名`);
  if (subtypeLabel) summaryBits.push(subtypeLabel);

  return {
    sourceId: SOURCE.id,
    externalId: String(it.id),
    sourceUrl: publicUrl,
    applyUrl: publicUrl,
    title: it.title,
    titleAlt: null,
    summary: summaryBits.filter(Boolean).join(" · ") || null,
    description: description ? description.slice(0, 3500) : null,
    organizer: it.organisation?.name ?? null,
    organizerUrl: it.organisation?.public_url ? `https://unstop.com/${it.organisation.public_url}` : null,
    startAt,
    endAt,
    startDate,
    endDate: sameDay ? endDate : endDate,
    regDeadline,
    regStartAt,
    deadlineKind: regDeadline ? "registration" : "unknown",
    mode,
    cityZh: geo?.cityZh ?? null,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? addr?.state ?? null,
    country: geo?.country ?? countryName,
    countryCode: geo?.countryCode ?? (addr?.country?.alpha_2 ? addr.country.alpha_2.toUpperCase() : null),
    continent: geo?.continent ?? null,
    venue: mode === "offline" || mode === "hybrid" ? locationHints || null : null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    prizeRaw,
    prizeAmount: prizeParsed.amount,
    prizeCurrency: prizeParsed.currency,
    prizeCny: prizeParsed.cny,
    teamMin: team?.min ?? null,
    teamMax: team?.max ?? null,
    teamRaw: team?.raw ?? null,
    eligibilityRaw: el.raw,
    eligibility: el.keys,
    tracks: skills,
    tags,
    participantsCount: it.registerCount ?? null,
    coverImage: it.thumb || it.logoUrl2 || it.logoUrl || it.organisation?.logoUrl2 || null,
    sourceStatusRaw: [it.status, it.regnRequirements?.reg_status, it.regnRequirements?.remain_days].filter(Boolean).join(" / ") || null,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

export type { NormalizedRecord };

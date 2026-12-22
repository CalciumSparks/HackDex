import type { EventRow, NormalizedRecord, SourceDef } from "../types";
import { computeQuality, parseFieldSources, type MergeableFields } from "../dedupe";
import { CITY_ALIAS_LIST, COUNTRY_BY_CODE } from "../geo";

export interface AttachedRecord {
  rec: NormalizedRecord;
  trust: number;
  sourceId: string;
}

const AGGREGATOR_HOSTS = new Set([
  "hackertrip.space",
  "hackertrip.cn",
  "hackathonweekly.com",
  "devfolio.co",
  "devpost.com",
  "dorahacks.io",
  "unstop.com",
  "mlh.com",
  "www.mlh.com",
  "mlh.io",
]);

function hostIsAggregator(url: string | null): boolean {
  if (!url) return true;
  try {
    const h = new URL(url).hostname.toLowerCase();
    return AGGREGATOR_HOSTS.has(h) || [...AGGREGATOR_HOSTS].some((a) => h.endsWith(`.${a}`));
  } catch {
    return true;
  }
}

export interface MergedEvent {
  fields: Omit<EventRow, "id" | "slug" | "created_at" | "updated_at" | "manual_override" | "is_active" | "merged_into" | "field_confidence" | "link_checked_at" | "link_status" | "verified_by"> & {
    slug?: string;
  } & { deadline_kind: string | null };
  fieldConfidence: Record<string, number>;
  categories: string[];
  eligibility: string[];
  tags: string[];
}

/**
 * Deterministic merge of all source records attached to one canonical event.
 * Rule: higher-trust source wins field-by-field; for text fields the Chinese version
 * is preferred when available (the product's primary audience). Cross-source
 * disagreements lower the per-field confidence instead of silently picking one.
 */
export function mergeAttached(attached: AttachedRecord[]): MergedEvent {
  // Highest trust first; stable order by sourceId for determinism.
  const sorted = [...attached].sort((a, b) => b.trust - a.trust || a.sourceId.localeCompare(b.sourceId));
  const fieldSources: Record<string, string> = {};
  const fieldConfidence: Record<string, number> = {};

  function pick<T>(field: string, getter: (r: NormalizedRecord) => T | null | undefined, opts: { accept?: (v: T) => boolean; conflict?: (a: T, b: T) => boolean } = {}): T | null {
    const accept = opts.accept ?? (() => true);
    const values: { v: T; src: string; trust: number }[] = [];
    for (const a of sorted) {
      const v = getter(a.rec);
      if (v !== null && v !== undefined && v !== "" && accept(v)) values.push({ v, src: a.sourceId, trust: a.trust });
    }
    if (values.length === 0) {
      fieldConfidence[field] = 0;
      return null;
    }
    const chosen = values[0];
    fieldSources[field] = chosen.src;
    const disagree = opts.conflict ? values.some((x) => opts.conflict!(chosen.v, x.v)) : false;
    fieldConfidence[field] = round2(chosen.trust * (disagree ? 0.8 : 1));
    return chosen.v;
  }

  // ---- Title: prefer zh-locale record's title ----
  const zhRecords = sorted.filter((a) => a.rec.locale === "zh" && a.rec.title);
  const enRecords = sorted.filter((a) => a.rec.locale !== "zh" && a.rec.title);
  let title: string;
  let titleAlt: string | null = null;
  let titleSource: string;
  if (zhRecords.length > 0) {
    title = zhRecords[0].rec.title;
    titleSource = zhRecords[0].sourceId;
    const alt = enRecords[0]?.rec.title ?? zhRecords[1]?.rec.title ?? null;
    titleAlt = alt && alt !== title ? alt : null;
    fieldConfidence.title = round2(zhRecords[0].trust);
  } else {
    title = sorted[0].rec.title;
    titleSource = sorted[0].sourceId;
    fieldConfidence.title = round2(sorted[0].trust);
  }
  fieldSources.title = titleSource;

  const summary = pick("summary", (r) => r.summary, {
    conflict: (a, b) => similarityLoose(a, b) < 0.25,
  });
  // For long text, prefer Chinese description when it is substantive; otherwise the highest-trust one.
  const zhDesc = sorted.find((a) => a.rec.locale === "zh" && (a.rec.description?.length ?? 0) >= 40 && a.rec.description);
  const longDesc = sorted.find((a) => (a.rec.description?.length ?? 0) >= 40 && a.rec.description);
  const chosenDesc = zhDesc ?? longDesc ?? sorted.find((a) => a.rec.description);
  if (chosenDesc) {
    fieldSources.description = chosenDesc.sourceId;
    fieldConfidence.description = round2(chosenDesc.trust);
  } else fieldConfidence.description = 0;

  const organizer = pick("organizer", (r) => r.organizer, { conflict: (a, b) => norm(a) !== norm(b) && !norm(a).includes(norm(b)) && !norm(b).includes(norm(a)) });
  const organizerUrl = pick("organizer_url", (r) => r.organizerUrl);

  // ---- Mode / geo: prefer concrete answers from more trusted sources ----
  const mode = pick("mode", (r) => r.mode, { accept: (v) => v !== "unknown", conflict: (a, b) => a !== b }) ?? "unknown";
  const geoOrder = [...sorted].sort((a, b) => (b.rec.geoConfidence ?? 0) - (a.rec.geoConfidence ?? 0) || b.trust - a.trust);
  const geoConflict = new Set(geoOrder.map((a) => a.rec.cityEn ?? a.rec.cityZh)).size > 1 && geoOrder.some((a) => a.rec.cityZh || a.rec.cityEn);
  const pickGeo = <K extends keyof NormalizedRecord>(k: K): NormalizedRecord[K] | null => {
    for (const a of geoOrder) {
      const v = a.rec[k];
      if (v !== null && v !== undefined && v !== "") return v;
    }
    return null;
  };
  const cityZh = pickGeo("cityZh");
  const cityEn = pickGeo("cityEn");
  const region = pickGeo("region");
  const country = pickGeo("country");
  const countryCode = pickGeo("countryCode");
  const continent = pickGeo("continent");
  const venue = pickGeo("venue");
  const lat = pickGeo("lat");
  const lng = pickGeo("lng");
  const geoConfidence = geoOrder.reduce((m, a) => Math.max(m, a.rec.geoConfidence ?? 0), 0);
  // Backfill: an event with a country code but no continent (older records / partial sources).
  let continentFinal = continent;
  let countryFinal = country;
  let countryCodeFinal = countryCode;
  if (!continentFinal && countryCodeFinal) {
    const c = COUNTRY_BY_CODE[countryCodeFinal.toUpperCase()];
    if (c) continentFinal = c.continent;
    if (!countryFinal && c) countryFinal = c.en;
  }
  // Backfill a city from the venue / city text a source provided when our geo table did not recognise it
  // at fetch time (adapters stored raw venue strings like "Columbia University"). Low confidence, audit-able.
  let cityZhFinal = cityZh;
  let cityEnFinal = cityEn;
  let regionFinal = region;
  if (!cityZhFinal && !cityEnFinal && mode !== "online" && mode !== "unknown") {
    const textForCity = [venue, cityZh, cityEn].filter(Boolean).join(" ");
    if (textForCity) {
      const lower = textForCity.toLowerCase();
      let bestAlias: [string, string] | null = null;
      for (const [alias, zh] of CITY_ALIAS_LIST) {
        if (alias.length < 4 && !/[\u4e00-\u9fff]/.test(alias)) continue;
        if (alias.length > (bestAlias?.[0].length ?? 0) && lower.includes(alias)) bestAlias = [alias, zh];
      }
      if (bestAlias) {
        cityZhFinal = bestAlias[1];
        const srcRec = sorted.find((a) => a.rec.cityZh === bestAlias![1] || a.rec.venue === venue) ?? sorted[0];
        fieldSources.geo = srcRec.sourceId;
        fieldConfidence.geo = round2(srcRec.trust * 0.8);
        if (!countryCodeFinal) {
          const co = sorted.map((a) => a.rec.countryCode).find(Boolean) ?? null;
          if (co) countryCodeFinal = co;
        }
      }
    }
  }
  // geoBackfillDone
  if (cityZhFinal || cityEnFinal) {
    const geoTop = geoOrder.find((a) => a.rec.cityZh === cityZh && a.rec.cityEn === cityEn) ?? geoOrder.find((a) => a.rec.cityZh || a.rec.cityEn)!;
    if (!fieldSources.geo || fieldSources.geo === geoTop.sourceId) {
      fieldSources.geo = geoTop.sourceId;
      fieldConfidence.geo = round2(geoTop.trust * (geoConflict ? 0.8 : 1));
    }
  }

  // ---- Dates ----
  const startRec = sorted.find((a) => a.rec.startDate);
  const endRec = sorted.find((a) => a.rec.endDate);
  const startDate = startRec?.rec.startDate ?? null;
  const endDateRaw = endRec?.rec.endDate ?? null;
  const endDate = endDateRaw && startDate && endDateRaw < startDate ? startDate : endDateRaw;
  const startAt = startRec?.rec.startAt ?? null;
  const endAt = endRec?.rec.endAt ?? null;
  if (startRec) {
    fieldSources.start_date = startRec.sourceId;
    fieldConfidence.start_date = round2(startRec.trust);
  } else fieldConfidence.start_date = 0;
  if (endRec) {
    fieldSources.end_date = endRec.sourceId;
    fieldConfidence.end_date = round2(endRec.trust);
  } else fieldConfidence.end_date = 0;

  // Deadline: prefer explicit registration deadlines; among equals take the earliest (conservative for users).
  const regCands = sorted.filter((a) => a.rec.regDeadline && a.rec.regDeadline !== startDate);
  const explicitReg = regCands.filter((a) => a.rec.deadlineKind === "registration");
  const pool = explicitReg.length > 0 ? explicitReg : regCands;
  let regDeadline: string | null = null;
  let deadlineKind: string | null = null;
  let regStartAt: string | null = null;
  if (pool.length > 0) {
    const earliest = [...pool].sort((a, b) => Date.parse(a.rec.regDeadline!) - Date.parse(b.rec.regDeadline!))[0];
    regDeadline = earliest.rec.regDeadline;
    deadlineKind = earliest.rec.deadlineKind;
    fieldSources.reg_deadline = earliest.sourceId;
    const spread = pool.some((a) => Math.abs(Date.parse(a.rec.regDeadline!) - Date.parse(regDeadline!)) > 2 * 86_400_000);
    fieldConfidence.reg_deadline = round2(earliest.trust * (spread ? 0.8 : 1));
    regStartAt = pool.map((a) => a.rec.regStartAt).filter(Boolean).sort()[0] ?? null;
  } else {
    fieldConfidence.reg_deadline = 0;
  }

  // ---- URLs ----
  const urlCands = sorted
    .map((a) => ({ url: a.rec.applyUrl, src: a.sourceId, trust: a.trust }))
    .filter((x) => !!x.url);
  const officialPick = urlCands.find((x) => !hostIsAggregator(x.url)) ?? urlCands[0] ?? null;
  const officialUrl = officialPick?.url ?? null;
  if (officialPick) {
    fieldSources.official_url = officialPick.src;
    fieldConfidence.official_url = round2(officialPick.trust * (hostIsAggregator(officialPick.url) ? 0.6 : 1));
  } else fieldConfidence.official_url = 0;
  const applyUrl = urlCands[0]?.url ?? officialUrl;
  if (urlCands[0]) {
    fieldSources.apply_url = urlCands[0].src;
    fieldConfidence.apply_url = round2(urlCands[0].trust);
  }

  // ---- Cover / prize / teams / eligibility / fees ----
  const coverImage = pick("cover_image", (r) => r.coverImage);
  // Prize: highest-trust record carrying a CNY-convertible amount; fall back to any raw prize text.
  const prizeRec = sorted.find((a) => a.rec.prizeCny !== null && a.rec.prizeCny !== undefined && a.rec.prizeCny > 0) ?? sorted.find((a) => a.rec.prizeRaw);
  let prizeRaw: string | null = null;
  let prizeCny: number | null = null;
  let prizeAmount: number | null = null;
  let prizeCurrency: string | null = null;
  if (prizeRec) {
    prizeRaw = prizeRec.rec.prizeRaw;
    prizeCny = prizeRec.rec.prizeCny;
    prizeAmount = prizeRec.rec.prizeAmount;
    prizeCurrency = prizeRec.rec.prizeCurrency;
    if (prizeRaw) {
      fieldSources.prize = prizeRec.sourceId;
      fieldConfidence.prize = round2(prizeRec.trust * (prizeCny !== null && prizeRaw && /万|undefined/.test(prizeRaw) ? 0.9 : 1));
    }
  }
  if (fieldConfidence.prize === undefined) fieldConfidence.prize = 0;

  const teamRec = sorted.find((a) => a.rec.teamMin || a.rec.teamMax);
  const teamRaw = teamRec?.rec.teamRaw ?? pick("team_raw", (r) => r.teamRaw);
  if (teamRec) {
    fieldSources.team = teamRec.sourceId;
    fieldConfidence.team = round2(teamRec.trust);
  } else fieldConfidence.team = 0;

  const eligibilityRaw = pick("eligibility_raw", (r) => r.eligibilityRaw);
  // Registration fee: the most trusted source with an explicit verdict (paid-with-amount > free > vague paid) wins.
  // When sources disagree (one says free, another says paid) the higher-trust verdict wins and confidence is discounted.
  const feeVerdicts = sorted.filter((a) => a.rec.cost === "free" || a.rec.cost === "paid");
  const feeRec = feeVerdicts.find((a) => a.rec.cost === "paid" && (a.rec.fee?.amount ?? null) !== null) ?? feeVerdicts[0];
  const cost = (feeRec?.rec.cost ?? "unknown") as EventRow["cost"];
  const feeAmount = feeRec?.rec.fee?.amount ?? null;
  const feeCurrency = feeRec?.rec.fee?.currency ?? null;
  const feeCny = feeRec?.rec.fee?.cny ?? null;
  const feeEvidence = feeRec?.rec.fee?.evidence ?? null;
  const feePerTeam = feeRec?.rec.fee?.perTeam ? 1 : 0;
  if (feeRec) {
    fieldSources.cost = feeRec.sourceId;
    fieldSources.fee = feeRec.sourceId;
    const disagree = feeVerdicts.some((a) => a.rec.cost !== cost);
    fieldConfidence.cost = round2(feeRec.trust * (disagree ? 0.75 : 1));
  } else {
    fieldConfidence.cost = 0;
  }
  const feeRaw = pick("fee_raw", (r) => r.feeRaw);
  const participantsCount = sorted.reduce<number | null>((m, a) => Math.max(m ?? 0, a.rec.participantsCount ?? 0) || m, null);

  // ---- Unions ----
  const categories = [...new Set(sorted.flatMap((a) => a.rec.categories))];
  const eligibility = [...new Set(sorted.flatMap((a) => a.rec.eligibility))];
  const tagSeen = new Set<string>();
  const tags: string[] = [];
  for (const a of sorted) {
    for (const t of a.rec.tags) {
      const k = t.toLowerCase();
      if (tagSeen.has(k)) continue;
      tagSeen.add(k);
      tags.push(t);
      if (tags.length >= 20) break;
    }
    if (tags.length >= 20) break;
  }

  const sourceIds = new Set(sorted.map((a) => a.sourceId));
  const trustScore = round2(sorted.reduce((m, a) => Math.max(m, a.trust), 0));
  const lastVerified = sorted.map((a) => a.rec.verifiedAt).filter(Boolean).sort().pop() ?? null;

  const fields: MergedEvent["fields"] = {
    title,
    title_alt: titleAlt,
    summary: summary ?? null,
    description: chosenDesc?.rec.description ?? null,
    organizer: organizer ?? null,
    organizer_url: organizerUrl ?? null,
    mode: mode as EventRow["mode"],
    city: cityZhFinal ?? cityEnFinal ?? null,
    city_en: cityEnFinal ?? null,
    region: regionFinal ?? null,
    country: countryFinal ?? null,
    country_code: countryCodeFinal ?? null,
    continent: continentFinal ?? null,
    venue: venue ?? null,
    lat: lat ?? null,
    lng: lng ?? null,
    geo_confidence: fieldSources.geo ? Math.max(geoConfidence, 0.5) : geoConfidence,
    start_at: startAt,
    end_at: endAt,
    start_date: startDate,
    end_date: endDate,
    reg_deadline: regDeadline,
    deadline_kind: deadlineKind,
    reg_start_at: regStartAt,
    official_url: officialUrl,
    apply_url: applyUrl ?? null,
    cover_image: coverImage ?? null,
    prize_raw: prizeRaw ?? null,
    prize_amount: prizeAmount,
    prize_currency: prizeCurrency,
    prize_cny: prizeCny,
    team_min: teamRec?.rec.teamMin ?? null,
    team_max: teamRec?.rec.teamMax ?? null,
    team_raw: teamRaw ?? null,
    eligibility_raw: eligibilityRaw ?? null,
    fee_raw: feeRaw ?? null,
    fee_amount: feeAmount,
    fee_currency: feeCurrency,
    fee_cny: feeCny,
    fee_evidence: feeEvidence,
    fee_per_team: feePerTeam,
    cost: cost as EventRow["cost"],
    participants_count: participantsCount,
    locale: zhRecords.length > 0 ? "zh" : sorted[0]?.rec.locale ?? "en",
    source_count: sourceIds.size,
    quality_score: 0,
    trust_score: trustScore,
    field_sources: JSON.stringify(fieldSources),
    last_verified_at: lastVerified,
  };
  fields.quality_score = computeQuality(fields as unknown as MergeableFields);

  return { fields, fieldConfidence, categories, eligibility, tags };
}

function norm(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function similarityLoose(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const set = new Set<string>();
  for (let i = 0; i < x.length - 1; i++) set.add(x.slice(i, i + 2));
  let inter = 0;
  let total = 0;
  for (let i = 0; i < y.length - 1; i++) {
    total++;
    if (set.has(y.slice(i, i + 2))) inter++;
  }
  return (2 * inter) / (Math.max(1, x.length - 1) + Math.max(1, y.length - 1));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Field-source labels for the UI ("Devpost", "MLH"...). */
export function fieldSourceName(sourceId: string | undefined, sources: SourceDef[]): string | null {
  if (!sourceId) return null;
  return sources.find((s) => s.id === sourceId)?.name ?? sourceId;
}

export function readFieldSources(json: string | null | undefined): Record<string, string> {
  return parseFieldSources(json ?? "{}");
}

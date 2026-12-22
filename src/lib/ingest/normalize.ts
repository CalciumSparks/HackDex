import type { EligibilityKey, Mode } from "../taxonomy";
import { classifyCategories } from "../taxonomy";
import type { DeadlineKind, NormalizedRecord } from "../types";
import { toCny } from "../money";
import { parseFeeText, type FeeParsed } from "./fee";
import { parseDate, toDateOnly, toIso } from "../dates";

/** Everything an adapter can reasonably provide; the rest is defaulted in `finalizeRecord`. */
export type RecordDraft = Partial<NormalizedRecord> &
  Pick<NormalizedRecord, "sourceId" | "externalId" | "sourceUrl" | "title">;

export function finalizeRecord(d: RecordDraft, now: Date = new Date()): NormalizedRecord {
  const startAt = toIso(d.startAt);
  const endAt = toIso(d.endAt);
  const startDate = d.startDate ?? toDateOnly(d.startDate ?? startAt ?? null);
  const endDate = d.endDate ?? toDateOnly(d.endDate ?? endAt ?? null);
  const regDeadline = d.regDeadline ? normalizeDeadline(d.regDeadline) : null;

  const title = cleanText(d.title) ?? d.title;
  const titleAlt = d.titleAlt ? cleanText(d.titleAlt) : null;
  const summary = d.summary ? clampText(cleanText(d.summary) ?? "", 320) : null;
  const description = d.description ? clampText(cleanText(d.description) ?? "", 6000) : null;

  const textForClassify = [title, titleAlt, summary, description, d.organizer, ...(d.tracks ?? []), ...(d.tags ?? [])]
    .filter(Boolean)
    .join("\n");
  const categories = d.categories && d.categories.length > 0 ? d.categories : classifyCategories(textForClassify, d.tracks ?? []);

  const eligibilityText = [d.eligibilityRaw, title, summary, description].filter(Boolean).join("\n");
  const eligibility = d.eligibility && d.eligibility.length > 0 ? d.eligibility : inferEligibility(eligibilityText, d.tracks ?? []);

  const team = !d.teamMin && !d.teamMax ? inferTeam(d.teamRaw ?? eligibilityText) : { min: d.teamMin ?? null, max: d.teamMax ?? null, raw: d.teamRaw ?? null };

  let prizeCny = d.prizeCny ?? null;
  if (prizeCny === null && d.prizeAmount != null && d.prizeCurrency) prizeCny = toCny(d.prizeAmount, d.prizeCurrency);

  // ---- Registration fee: structured from free text (or explicit draft fields) ----
  const feeText = [title, summary, description, d.eligibilityRaw, d.feeRaw].filter(Boolean).join("\n");
  const parsedFee = d.fee && d.fee.cost !== "unknown" ? d.fee : d.feeRaw ? parseFeeText(d.feeRaw) : parseFeeText(feeText);
  const fee: FeeParsed = parsedFee.cost === "unknown" && d.feeRaw ? { ...parsedFee, ...parseFeeText(d.feeRaw) } : parsedFee;
  const feeCny = fee.cny ?? (fee.amount !== null && fee.currency ? toCny(fee.amount, fee.currency) : null);
  const feeFinal: NormalizedRecord["fee"] = { cost: d.cost ?? fee.cost, amount: fee.amount, currency: fee.currency, cny: feeCny, perTeam: fee.perTeam, evidence: fee.evidence };

  const cleanDraft: NormalizedRecord = {
    sourceId: d.sourceId,
    externalId: String(d.externalId),
    sourceUrl: d.sourceUrl,
    applyUrl: d.applyUrl ?? null,
    title,
    titleAlt: titleAlt && titleAlt !== title ? titleAlt : null,
    summary,
    description,
    organizer: d.organizer ? cleanText(d.organizer) : null,
    organizerUrl: d.organizerUrl ?? null,
    startAt,
    endAt,
    startDate,
    endDate,
    regDeadline,
    regStartAt: toIso(d.regStartAt),
    deadlineKind: d.deadlineKind ?? (regDeadline ? "unknown" : "unknown"),
    mode: (d.mode ?? "unknown") as Mode,
    cityZh: d.cityZh ?? null,
    cityEn: d.cityEn ?? null,
    region: d.region ?? null,
    country: d.country ?? null,
    countryCode: d.countryCode ?? null,
    continent: d.continent ?? null,
    venue: d.venue ?? null,
    lat: d.lat ?? null,
    lng: d.lng ?? null,
    geoConfidence: d.geoConfidence ?? 0,
    prizeRaw: d.prizeRaw ? cleanText(d.prizeRaw) : null,
    prizeAmount: d.prizeAmount ?? null,
    prizeCurrency: d.prizeCurrency ?? null,
    prizeCny,
    teamMin: team.min,
    teamMax: team.max,
    teamRaw: team.raw ?? null,
    eligibilityRaw: d.eligibilityRaw ? cleanText(d.eligibilityRaw) : null,
    eligibility,
    cost: feeFinal.cost,
    feeRaw: d.feeRaw ? cleanText(d.feeRaw) : null,
    fee: feeFinal,
    tracks: dedupeStrings(d.tracks ?? []),
    categories: dedupeStrings(categories),
    tags: dedupeStrings(d.tags ?? []).slice(0, 24),
    participantsCount: d.participantsCount ?? null,
    coverImage: d.coverImage ?? null,
    sourceStatusRaw: d.sourceStatusRaw ?? null,
    locale: d.locale ?? (/[\u4e00-\u9fff]/.test(title) ? "zh" : "en"),
    verifiedAt: d.verifiedAt ?? now.toISOString(),
  };
  return cleanDraft;
}

/** Normalise a deadline: full ISO is kept; date-only becomes end-of-day UTC. */
export function normalizeDeadline(v: string | number | Date): string | null {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
    // A bare calendar date: deadline holds through the whole day. Store as 23:59:59Z.
    return `${v.trim()}T23:59:59Z`;
  }
  return toIso(v as string | number);
}

export function cleanText(s: string | null | undefined): string | null {
  if (!s) return null;
  const out = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&ndash;|–/g, "–")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/^\s+|\s+$/g, "");
  return out || null;
}

export function clampText(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + "…";
}

export function dedupeStrings(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const v = raw.trim();
    if (!v) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

/** Heuristic eligibility extraction from free text / source labels. */
export function inferEligibility(text: string, labels: string[] = []): EligibilityKey[] {
  const keys = new Set<EligibilityKey>();
  const t = `${text}\n${labels.join(" ")}`;
  if (/beginner friendly/i.test(t)) keys.add("open"); // flag only
  if (/diversity|women only|underrepresented|women in tech|女性|多元/i.test(t)) keys.add("diversity");
  if (/\b(high school|highschool|high-school|高中生|中学生)\b|school students/i.test(t)) keys.add("high_school");
  if (/\b(students?|university|college|undergrad|undergraduate|graduate students?|campus)\b|高校|在校生|大学生|学生|校园/i.test(t)) keys.add("students");
  if (/\b(professionals?|developers?|engineers?|working professionals?|freshers?|corporate|employees)\b|职场|开发者|工程师|企业工程师|从业/i.test(t)) keys.add("professionals");
  if (keys.size === 0) keys.add("open");
  return [...keys];
}

/** Heuristic team-size extraction from "2–4 人/队", "teams of 2-5", "1–4 人组队". */
export function inferTeam(text: string | null | undefined): { min: number | null; max: number | null; raw: string | null } {
  if (!text) return { min: null, max: null, raw: null };
  const patterns: RegExp[] = [
    /(\d{1,2})\s*[-–—~至到]\s*(\d{1,2})\s*(?:人|名)?\s*(?:\/\s*队|per team|members?|人组队|人一队|人\/队|人每队)?/i,
    /teams? of\s*(?:up to\s*)?(\d{1,2})\s*[-–—to~]+\s*(\d{1,2})/i,
    /(?:team size|队伍人数|团队规模|组队人数)[^0-9]{0,6}(\d{1,2})\s*[-–—~至]\s*(\d{1,2})/i,
  ];
  const teamHints = /(per team|team|队|组队|成员|members)/i;
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const ctx = text.slice(Math.max(0, (m.index ?? 0) - 30), (m.index ?? 0) + m[0].length + 20);
      if (!teamHints.test(ctx)) continue;
      let min = parseInt(m[1], 10);
      let max = parseInt(m[2], 10);
      if (min > max) [min, max] = [max, min];
      if (min >= 1 && max >= 1 && max <= 50) return { min, max, raw: m[0].trim() };
    }
  }
  const single = text.match(/(?:solo|individual|单人|个人参赛)/i);
  if (single) return { min: 1, max: 1, raw: single[0] };
  return { min: null, max: null, raw: null };
}

export function inferCost(text: string | null | undefined): "free" | "paid" | "unknown" {
  if (!text) return "unknown";
  if (/免费参加|免报名费|0\s*报名费|不收费|均不收费|报名免费|free to (?:enter|join|participate)|no registration fee|no fee|free event|免费报名|0 fee|free admission|free registration/i.test(text)) return "free";
  if (/报名费\s*[¥$€₹]\s*[1-9]|(?:fee|price)\s*(?:of\s*)?[¥$€]\s*[1-9][\d,]*|paid event|费用[：:]\s*[¥$€]?\s*[1-9]|收费活动|付费参加/i.test(text)) return "paid";
  return "unknown";
}

/** Parse an amount like "20 万元+（总奖池）" is handled by money.ts; this is for fee strings. */
export function parseDateSafe(v: unknown): string | null {
  if (typeof v === "string" || typeof v === "number") return toIso(v) ?? (parseDate(v)?.toISOString() ?? null);
  return null;
}

export function unknownMode(): Mode {
  return "unknown";
}

export function asDeadlineKind(s: string | null | undefined): DeadlineKind {
  if (s === "submission" || s === "registration" || s === "rolling") return s;
  return "unknown";
}

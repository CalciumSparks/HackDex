/**
 * Client-safe personalization scoring for HackDex.
 *
 * No Node-only imports here: this module is used both by server components
 * (to build lightweight candidate lists) and by client components that compute
 * recommendations locally from localStorage preferences.
 */
import type { EventView } from "./types";
import { categoryLabel, MODE_LABELS, type Mode, type Status } from "./taxonomy";
import { formatCny } from "./money";

// ---------------------------------------------------------------------------
// Lightweight candidate shape passed from server -> client
// ---------------------------------------------------------------------------

/**
 * The subset of EventView fields needed to score, rank and render a compact card.
 * A full EventView is structurally assignable to this type.
 */
export type LightEvent = Pick<
  EventView,
  | "id"
  | "slug"
  | "title"
  | "title_alt"
  | "summary"
  | "mode"
  | "city"
  | "country"
  | "country_code"
  | "start_date"
  | "end_date"
  | "reg_deadline"
  | "status"
  | "days_left"
  | "prize_cny"
  | "prize_raw"
  | "cost"
  | "fee_amount"
  | "fee_currency"
  | "fee_cny"
  | "fee_per_team"
  | "categories"
  | "cover_image"
  | "organizer"
  | "source_count"
  | "quality_score"
  | "eligibility"
  | "tags"
  | "locale"
>;

/** Strip an EventView (or any superset) down to the fields sent over the wire. */
export function toLightEvent(e: LightEvent): LightEvent {
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    title_alt: e.title_alt ?? null,
    summary: e.summary ?? null,
    mode: e.mode ?? "unknown",
    city: e.city ?? null,
    country: e.country ?? null,
    country_code: e.country_code ?? null,
    start_date: e.start_date ?? null,
    end_date: e.end_date ?? null,
    reg_deadline: e.reg_deadline ?? null,
    status: e.status,
    days_left: e.days_left ?? null,
    prize_cny: e.prize_cny ?? null,
    prize_raw: e.prize_raw ?? null,
    cost: e.cost ?? "unknown",
    fee_amount: e.fee_amount ?? null,
    fee_currency: e.fee_currency ?? null,
    fee_cny: e.fee_cny ?? null,
    fee_per_team: e.fee_per_team ?? 0,
    categories: e.categories ?? [],
    cover_image: e.cover_image ?? null,
    organizer: e.organizer ?? null,
    source_count: e.source_count ?? 0,
    quality_score: e.quality_score ?? null,
    eligibility: e.eligibility ?? [],
    tags: e.tags ?? [],
    locale: e.locale ?? "en",
  };
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export type ProfileSignal = "view" | "fav" | "dismiss";

export interface ProfileWeights {
  view: number;
  fav: number;
  dismiss: number;
}

export const DEFAULT_PROFILE_WEIGHTS: ProfileWeights = { view: 1, fav: 5, dismiss: -0.5 };

/** Explicit interests the user picked themselves (from localStorage). */
export interface StatedInterests {
  categories?: string[];
  cities?: string[];
  modes?: string[];
}

export interface InterestProfile {
  /** Normalised 0..1 affinity per category slug. */
  categories: Record<string, number>;
  cities: Record<string, number>;
  modes: Record<string, number>;
  countries: Record<string, number>;
  /** 0..1 appetite for cash-prize events (higher prize pool → stronger pull). */
  priceBias: number;
  /** 0..1 preference for free-to-enter events. */
  freeBias: number;
  /** Where the affinities came from — used to phrase reasons ("你收藏了…" vs "你关注…"). */
  signal?: {
    favCategories: string[];
    favCities: string[];
    favCountries: string[];
    favModes: string[];
    interestCategories: string[];
    interestCities: string[];
    interestModes: string[];
  };
}

export const EMPTY_PROFILE: InterestProfile = {
  categories: {},
  cities: {},
  modes: {},
  countries: {},
  priceBias: 0,
  freeBias: 0,
};

/** A plain EventView is treated as a "view" (weight 1); pass `kind` to tag it. */
export type ProfileInput = LightEvent | { event: LightEvent; kind?: ProfileSignal; weight?: number };

/** Weight explicit (user-picked) interests so they register alongside a single favorite. */
const INTEREST_WEIGHT = { category: 3, city: 2.5, mode: 2 };

function maxNormalize(acc: Record<string, number>): Record<string, number> {
  let max = 0;
  for (const k of Object.keys(acc)) {
    if (acc[k] > max) max = acc[k];
  }
  const out: Record<string, number> = {};
  if (max <= 0) return out;
  for (const k of Object.keys(acc)) {
    const v = Math.max(0, acc[k]);
    if (v > 0) out[k] = Math.min(1, Math.round((v / max) * 1000) / 1000);
  }
  return out;
}

/**
 * Build an interest profile from events the user has interacted with.
 * Each favorite counts 5, each view 1, each dismiss −0.5 (configurable via `weights`).
 * Categories / cities / countries / modes are max-normalised to 0..1.
 */
export function buildProfile(events: ProfileInput[], weights?: Partial<ProfileWeights>): InterestProfile {
  const w: ProfileWeights = { ...DEFAULT_PROFILE_WEIGHTS, ...(weights ?? {}) };
  return accumulate(events, {}, w);
}

/**
 * Convenience builder used by the client views: blends favourites, dismissed and
 * recently viewed events with explicitly stated interests.
 */
export function buildProfileFrom(
  input: {
    favorites?: LightEvent[];
    dismissed?: LightEvent[];
    viewed?: LightEvent[];
    interests?: StatedInterests;
  },
  weights?: Partial<ProfileWeights>,
): InterestProfile {
  const w: ProfileWeights = { ...DEFAULT_PROFILE_WEIGHTS, ...(weights ?? {}) };
  const tagged: { event: LightEvent; kind: ProfileSignal }[] = [
    ...(input.favorites ?? []).map((event) => ({ event, kind: "fav" as const })),
    ...(input.dismissed ?? []).map((event) => ({ event, kind: "dismiss" as const })),
    ...(input.viewed ?? []).map((event) => ({ event, kind: "view" as const })),
  ];
  return accumulate(tagged, normalizeStated(input.interests), w);
}

function normalizeStated(i?: StatedInterests): Required<StatedInterests> {
  return {
    categories: [...new Set((i?.categories ?? []).filter(Boolean))],
    cities: [...new Set((i?.cities ?? []).filter(Boolean))],
    modes: [...new Set((i?.modes ?? []).filter((m) => m && m !== "unknown"))],
  };
}

function accumulate(events: ProfileInput[], stated: StatedInterests, w: ProfileWeights): InterestProfile {
  const categories: Record<string, number> = {};
  const cities: Record<string, number> = {};
  const modes: Record<string, number> = {};
  const countries: Record<string, number> = {};
  const favCategories = new Set<string>();
  const favCities = new Set<string>();
  const favCountries = new Set<string>();
  const favModes = new Set<string>();

  let knownCostWeight = 0;
  let freeWeight = 0;
  let prizeWeightTotal = 0;
  let prizeSignalSum = 0;

  const add = (acc: Record<string, number>, key: string | null | undefined, weight: number) => {
    if (!key) return;
    acc[key] = (acc[key] ?? 0) + weight;
  };

  for (const item of events) {
    const ev: LightEvent = "event" in item && item.event ? item.event : (item as LightEvent);
    const kind: ProfileSignal = "event" in item && item.event ? (item.kind ?? "view") : "view";
    const weight = "event" in item && item.event && typeof item.weight === "number" ? item.weight : w[kind];
    if (!Number.isFinite(weight) || weight === 0) continue;

    for (const c of ev.categories ?? []) {
      add(categories, c, weight);
      if (kind === "fav" && weight > 0) favCategories.add(c);
    }
    if (ev.city) {
      add(cities, ev.city, weight);
      if (kind === "fav" && weight > 0) favCities.add(ev.city);
    }
    if (ev.country_code) {
      add(countries, ev.country_code, weight);
      if (kind === "fav" && weight > 0) favCountries.add(ev.country_code);
    }
    if (ev.mode && ev.mode !== "unknown") {
      add(modes, ev.mode, weight);
      if (kind === "fav" && weight > 0) favModes.add(ev.mode);
    }

    // Price / fee biases come from positive signals only (favorites + views);
    // dismissed events don't meaningfully say anything about prize appetite.
    if (weight > 0 && (ev.status as Status) !== "ended") {
      if (ev.cost === "free" || ev.cost === "paid") {
        knownCostWeight += weight;
        if (ev.cost === "free") freeWeight += weight;
      }
      const prize = ev.prize_cny ?? 0;
      if (prize > 0) {
        prizeSignalSum += weight * prizeStrength(prize);
        prizeWeightTotal += weight;
      } else {
        prizeWeightTotal += weight;
      }
    }
  }

  const interestCategories = stated.categories ?? [];
  const interestCities = stated.cities ?? [];
  const interestModes = stated.modes ?? [];
  for (const c of interestCategories) add(categories, c, INTEREST_WEIGHT.category);
  for (const c of interestCities) add(cities, c, INTEREST_WEIGHT.city);
  for (const m of interestModes) add(modes, m, INTEREST_WEIGHT.mode);

  return {
    categories: maxNormalize(categories),
    cities: maxNormalize(cities),
    modes: maxNormalize(modes),
    countries: maxNormalize(countries),
    priceBias: prizeWeightTotal > 0 ? clamp01(prizeSignalSum / prizeWeightTotal) : 0,
    freeBias: knownCostWeight > 0 ? clamp01(freeWeight / knownCostWeight) : 0,
    signal: {
      favCategories: [...favCategories],
      favCities: [...favCities],
      favCountries: [...favCountries],
      favModes: [...favModes],
      interestCategories: [...interestCategories],
      interestCities: [...interestCities],
      interestModes: [...interestModes],
    },
  };
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : Math.round(n * 1000) / 1000;
}

/** How attractive a prize pool is, 0..1 (≥¥10 万 → 1, ≥¥1 万 → 0.75, any → 0.45). */
function prizeStrength(cny: number): number {
  if (cny >= 100_000) return 1;
  if (cny >= 10_000) return 0.75;
  if (cny > 0) return 0.45;
  return 0;
}

/** True when the profile has enough signal to compute personalised recommendations. */
export function hasProfileSignal(p: InterestProfile): boolean {
  return (
    Object.keys(p.categories).length > 0 ||
    Object.keys(p.cities).length > 0 ||
    Object.keys(p.modes).length > 0 ||
    Object.keys(p.countries).length > 0 ||
    p.priceBias > 0 ||
    p.freeBias > 0
  );
}

export interface ProfileSummary {
  categories: { slug: string; label: string; weight: number }[];
  cities: { key: string; weight: number }[];
  modes: { key: string; label: string; weight: number }[];
  countries: { code: string; weight: number }[];
}

/** Top affinities, sorted by weight — for rendering "你的兴趣画像" on /me. */
export function summarizeProfile(p: InterestProfile, limit = 6): ProfileSummary {
  const top = <T extends string>(rec: Record<string, number>): [T, number][] =>
    (Object.entries(rec) as [T, number][]).sort((a, b) => b[1] - a[1]).slice(0, limit);
  return {
    categories: top<string>(p.categories).map(([slug, weight]) => ({ slug, label: categoryLabel(slug).zh, weight })),
    cities: top<string>(p.cities).map(([key, weight]) => ({ key, weight })),
    modes: top<string>(p.modes).map(([key, weight]) => ({ key, label: MODE_LABELS[key as Mode]?.zh ?? key, weight })),
    countries: top<string>(p.countries).map(([code, weight]) => ({ code, weight })),
  };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export interface ScoreResult {
  score: number;
  reasons: string[];
}

const LIVE_STATUSES = new Set<string>(["open", "closing_soon", "upcoming", "ongoing"]);

/** Whether an event is actionable enough to recommend. */
export function isRecommendableStatus(s: string): boolean {
  return LIVE_STATUSES.has(s);
}

function deadlineDaysLeft(e: LightEvent, now: Date): number | null {
  const iso = e.reg_deadline ?? (e.start_date ? `${e.start_date}T23:59:59Z` : null);
  if (iso) {
    const t = Date.parse(iso);
    if (!Number.isNaN(t)) return Math.ceil((t - now.getTime()) / 86_400_000);
  }
  return e.days_left ?? null;
}

type ReasonEntry = { text: string; points: number };

/**
 * Score a single event against an interest profile + generic quality signals.
 *
 * Components (max points):
 *   category overlap 34 (+4 for 2+ matches) · city 16 · country 8 · mode 10
 *   prize appetite 8 · free preference 6 (−4 if paid) · urgency/status 18
 *   quality 8 · multi-source corroboration 6 · zh locale 1.5
 */
export function scoreEvent(e: LightEvent, profile: InterestProfile, now: Date = new Date()): ScoreResult {
  const reasons: ReasonEntry[] = [];
  const sig = profile.signal;
  let score = 0;

  // --- Interest overlap -----------------------------------------------------
  const catMatches: { slug: string; w: number }[] = [];
  for (const c of e.categories ?? []) {
    const w = profile.categories[c] ?? 0;
    if (w > 0) catMatches.push({ slug: c, w });
  }
  if (catMatches.length > 0) {
    catMatches.sort((a, b) => b.w - a.w);
    const top = catMatches[0];
    // Broadly-tagged events ("tagged with everything") should not dominate a focused
    // event: gently damp the category overlap once an event carries more than 3 tags.
    const breadth = Math.max(0.55, 1 - 0.04 * Math.max(0, (e.categories?.length ?? 0) - 3));
    const catPts = 34 * top.w * breadth + (catMatches.length >= 2 ? 4 : 0);
    score += catPts;
    const label = categoryLabel(top.slug).zh;
    const fromFav = sig?.favCategories.includes(top.slug);
    const fromInterest = sig?.interestCategories.includes(top.slug);
    reasons.push({
      text: fromFav ? `因为你收藏了 ${label}` : fromInterest ? `你关注 ${label}` : `与你常看的 ${label} 相关`,
      points: catPts,
    });
  }

  if (e.city) {
    const w = profile.cities[e.city] ?? 0;
    if (w > 0) {
      score += 16 * w;
      reasons.push({ text: `你关注的城市：${e.city}`, points: 16 * w });
    }
  }

  if (e.country_code) {
    const w = profile.countries[e.country_code] ?? 0;
    if (w > 0 && (e.mode !== "online" || w >= 0.5)) {
      score += 8 * w;
      if (!e.city || !(profile.cities[e.city] > 0)) {
        reasons.push({ text: `你关注的国家/地区：${e.country ?? e.country_code}`, points: 8 * w });
      }
    }
  }

  if (e.mode && e.mode !== "unknown") {
    const w = profile.modes[e.mode] ?? 0;
    if (w > 0) {
      score += 10 * w;
      const label = MODE_LABELS[e.mode as Mode]?.zh ?? e.mode;
      const fromFav = sig?.favModes.includes(e.mode);
      reasons.push({ text: fromFav ? `你收藏过${label}活动` : `你偏好${label}活动`, points: 10 * w });
    }
  }

  // --- Prize appetite / free preference ------------------------------------
  const prize = e.prize_cny ?? 0;
  if (prize > 0 && profile.priceBias > 0) {
    const ps = prizeStrength(prize);
    const pts = 8 * profile.priceBias * ps;
    score += pts;
    if (prize >= 100_000) reasons.push({ text: `奖金 ¥${formatCny(prize)}+`, points: pts });
    else if (prize >= 10_000) reasons.push({ text: `奖金 ¥${formatCny(prize)}`, points: pts });
  }
  if (profile.freeBias > 0) {
    if (e.cost === "free") {
      const pts = 6 * profile.freeBias;
      score += pts;
      if (profile.freeBias >= 0.5) reasons.push({ text: "免费参加", points: pts });
    } else if (e.cost === "paid" && profile.freeBias >= 0.5) {
      score -= 4 * profile.freeBias;
    }
  }

  // --- Status / urgency ----------------------------------------------------
  const status = e.status as Status;
  let statusPts = 0;
  let urgencyPts = 0;
  const days = deadlineDaysLeft(e, now);
  if (status === "closing_soon") statusPts = 12;
  else if (status === "open") statusPts = 10;
  else if (status === "ongoing") statusPts = 8;
  else if (status === "upcoming") statusPts = 7;
  score += statusPts;

  if (status !== "ongoing" && status !== "ended" && status !== "closed" && days !== null) {
    if (days < 0) urgencyPts = 0;
    else if (days <= 3) urgencyPts = 6;
    else if (days <= 7) urgencyPts = 4;
    else if (days <= 14) urgencyPts = 2;
    else if (days <= 30) urgencyPts = 1;
    if (urgencyPts > 0) {
      score += urgencyPts;
      if (days <= 0) reasons.push({ text: "今天截止", points: urgencyPts + statusPts });
      else if (days <= 7) reasons.push({ text: `${days} 天后截止`, points: urgencyPts + statusPts });
      else if (days <= 14) reasons.push({ text: `${days} 天后截止`, points: urgencyPts });
    }
  } else if (status === "ongoing") {
    reasons.push({ text: "活动进行中", points: statusPts });
  }

  // --- Quality + corroboration --------------------------------------------
  const quality = Math.max(0, Math.min(100, e.quality_score ?? 0));
  score += (quality / 100) * 8;
  const sc = e.source_count ?? 0;
  if (sc >= 2) {
    const pts = Math.min(1, (sc - 1) / 2) * 6;
    score += pts;
    reasons.push({ text: `多源印证（${sc} 个来源）`, points: pts });
  }
  if (e.locale === "zh") score += 1.5;

  // Keep up to 3 strongest reasons, preserving informative order on ties.
  reasons.sort((a, b) => b.points - a.points);
  return {
    score: Math.round(score * 100) / 100,
    reasons: reasons.slice(0, 3).map((r) => r.text),
  };
}

// ---------------------------------------------------------------------------
// Ranking + diversification
// ---------------------------------------------------------------------------

export interface Recommendation<T extends LightEvent = LightEvent> {
  event: T;
  score: number;
  reasons: string[];
}

/** True when the profile overwhelmingly favours one category. */
function profileStronglySkewed(p: InterestProfile): boolean {
  const vals = Object.values(p.categories).filter((v) => v > 0).sort((a, b) => b - a);
  if (vals.length === 0) return false;
  const [first, second = 0] = vals;
  return first >= 0.9 && second <= 0.45;
}

/**
 * Rank live candidate events against a profile, excluding favorites / dismissed ids,
 * and diversify by primary category (at most 2 per category among top picks, or 4
 * when the profile strongly skews toward one category). Returns up to `limit` items.
 */
export function recommendEvents<T extends LightEvent>(
  events: T[],
  profile: InterestProfile,
  excludeIds: Set<number>,
  limit: number,
  now: Date = new Date(),
): Recommendation<T>[] {
  if (limit <= 0) return [];
  const skewed = profileStronglySkewed(profile);
  const cap = skewed ? 4 : 2;

  const scored: Recommendation<T>[] = [];
  for (const e of events) {
    if (excludeIds.has(e.id)) continue;
    if (!isRecommendableStatus(e.status)) continue;
    const r = scoreEvent(e, profile, now);
    scored.push({ event: e, score: r.score, reasons: r.reasons });
  }
  scored.sort((a, b) => {
    const d = b.score - a.score;
    if (Math.abs(d) > 1e-9) return d;
    const s = (b.event.source_count ?? 0) - (a.event.source_count ?? 0);
    if (s !== 0) return s;
    const q = (b.event.quality_score ?? 0) - (a.event.quality_score ?? 0);
    if (q !== 0) return q;
    return a.event.id - b.event.id;
  });

  const picked: Recommendation<T>[] = [];
  const overflow: Recommendation<T>[] = [];
  const perCat = new Map<string, number>();
  for (const r of scored) {
    if (picked.length >= limit) break;
    const primary = primaryCategory(r.event, profile);
    const count = perCat.get(primary) ?? 0;
    if (count >= cap) {
      overflow.push(r);
      continue;
    }
    perCat.set(primary, count + 1);
    picked.push(r);
  }
  // Back-fill from overflow if the category cap kept us below the requested limit.
  for (const r of overflow) {
    if (picked.length >= limit) break;
    picked.push(r);
  }
  return picked;
}

/** The category that best matches the profile (fallback: first category, or "other"). */
function primaryCategory(e: LightEvent, profile: InterestProfile): string {
  let best = "";
  let bestW = -1;
  for (const c of e.categories ?? []) {
    const w = profile.categories[c] ?? 0;
    if (w > bestW) {
      best = c;
      bestW = w;
    }
  }
  return best || "other";
}

/** Human label for an interest chip key used on /me and the onboarding row. */
export function interestLabel(kind: "category" | "mode" | "city", key: string): string {
  if (kind === "category") return categoryLabel(key).zh;
  if (kind === "mode") return MODE_LABELS[key as Mode]?.zh ?? key;
  return key;
}

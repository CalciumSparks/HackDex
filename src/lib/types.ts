import type { EligibilityKey, Mode } from "./taxonomy";

export type DeadlineKind = "submission" | "registration" | "rolling" | "unknown";

/** Intermediate normalised record emitted by every source adapter. */
export interface NormalizedRecord {
  sourceId: string;
  externalId: string;
  /** Page that describes the event on the source site (for attribution / traceability). */
  sourceUrl: string;
  /** Where to actually sign up / apply. */
  applyUrl: string | null;
  title: string;
  /** Alternative title (e.g. Chinese title alongside the English original). */
  titleAlt: string | null;
  summary: string | null;
  description: string | null;
  organizer: string | null;
  organizerUrl: string | null;
  /** ISO datetime (UTC) when precise, null otherwise. */
  startAt: string | null;
  endAt: string | null;
  /** YYYY-MM-DD, always set when startAt/endAt is set. */
  startDate: string | null;
  endDate: string | null;
  /** Registration (or submission, when that's what the source calls its deadline) deadline. */
  regDeadline: string | null;
  regStartAt: string | null;
  deadlineKind: DeadlineKind;
  mode: Mode;
  cityZh: string | null;
  cityEn: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  continent: string | null;
  venue: string | null;
  lat: number | null;
  lng: number | null;
  geoConfidence: number;
  prizeRaw: string | null;
  prizeAmount: number | null;
  prizeCurrency: string | null;
  prizeCny: number | null;
  teamMin: number | null;
  teamMax: number | null;
  teamRaw: string | null;
  eligibilityRaw: string | null;
  eligibility: EligibilityKey[];
  cost: "free" | "paid" | "unknown";
  feeRaw: string | null;
  /** Structured registration fee (parsed from text or given by the source). */
  fee: { cost: "free" | "paid" | "unknown"; amount: number | null; currency: string | null; cny: number | null; perTeam: boolean; evidence: string | null };
  /** Raw labels as given by the source taxonomy. */
  tracks: string[];
  /** Mapped HackDex controlled-vocabulary category slugs. */
  categories: string[];
  tags: string[];
  participantsCount: number | null;
  coverImage: string | null;
  sourceStatusRaw: string | null;
  locale: "zh" | "en";
  verifiedAt: string;
}

export interface SourceDef {
  id: string;
  name: string;
  kind: "api" | "html" | "rss" | "dataset";
  homepage: string;
  fetchIntervalMinutes: number;
  trustWeight: number;
  robotsPolicy: string;
  adapterConfig: Record<string, unknown>;
}

export interface EventRow {
  id: number;
  slug: string;
  title: string;
  title_alt: string | null;
  summary: string | null;
  description: string | null;
  organizer: string | null;
  organizer_url: string | null;
  mode: Mode;
  city: string | null;
  city_en: string | null;
  region: string | null;
  country: string | null;
  country_code: string | null;
  continent: string | null;
  venue: string | null;
  lat: number | null;
  lng: number | null;
  geo_confidence: number | null;
  start_at: string | null;
  end_at: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  deadline_kind: string | null;
  reg_start_at: string | null;
  official_url: string | null;
  apply_url: string | null;
  cover_image: string | null;
  prize_raw: string | null;
  prize_cny: number | null;
  prize_currency: string | null;
  prize_amount: number | null;
  team_min: number | null;
  team_max: number | null;
  team_raw: string | null;
  eligibility_raw: string | null;
  fee_raw: string | null;
  fee_amount: number | null;
  fee_currency: string | null;
  fee_cny: number | null;
  fee_evidence: string | null;
  fee_per_team: number;
  cost: "free" | "paid" | "unknown";
  participants_count: number | null;
  locale: string;
  source_count: number;
  quality_score: number | null;
  trust_score: number | null;
  field_sources: string;
  field_confidence: string;
  last_verified_at: string | null;
  link_status: string;
  is_active: number;
  manual_override: number;
  merged_into: number | null;
  created_at: string;
  updated_at: string;
}

/** An EventRow decorated with computed status + taxonomy arrays (what pages consume). */
export interface EventView extends EventRow {
  status: string;
  days_left: number | null;
  deadline_at: string | null;
  categories: string[];
  eligibility: string[];
  tags: string[];
  /** Source ids that currently contribute a record (filled by the search layer). */
  sources: string[];
}

export interface EventSourceView {
  sourceId: string;
  sourceName: string;
  trustWeight: number;
  externalId: string;
  sourceUrl: string;
  applyUrl: string | null;
  title: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string;
  verifiedAt: string | null;
}

import type { SourceDef, NormalizedRecord } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { parsePrizeText } from "../../money";
import { cleanText, inferTeam } from "../normalize";
import type { EligibilityKey, Mode } from "../../taxonomy";

/**
 * hackathon.com.cn (黑客松.com / 黑客松雷达) — publishes an open, verifiable dataset
 * of hackathons and AI competitions. It is Chinese-first and includes events not
 * listed on the international platforms (Tianchi, ModelScope, Saikr, WaytoAGI, ...).
 * Used as a corroborating source: its own Devpost/MLH relays are merged into the
 * original event by the dedupe layer.
 */
export const SOURCE: SourceDef = {
  id: "hackathoncom",
  name: "黑客松.com 开放数据",
  kind: "dataset",
  homepage: "https://黑客松.com",
  fetchIntervalMinutes: 1440,
  trustWeight: 0.8,
  robotsPolicy: "Open machine-readable dataset published for syndication (api/search.json, updated daily). One request per run; gzip compressed (~1 MB).",
  adapterConfig: {
    url: "http://xn--ubtw9y6z8b.com/api/search.json",
    note: "1800+ records with publish_ready verification; includes lifecycle, confidence, verified_at, eligibility, prize notes.",
    keepFutureWindowDays: 14,
  },
};

interface HsdRecord {
  id: string;
  name: string;
  organizer?: string | null;
  url?: string | null;
  deadline?: string | null;
  deadline_kind?: string | null;
  start?: string | null;
  end?: string | null;
  mode?: string | null;
  city?: string | null;
  country?: string | null;
  prize?: string | null;
  prizes_note?: string | null;
  lifecycle?: string | null;
  confidence?: string | null;
  publish_ready?: boolean;
  verified_at?: string | null;
  register_url?: string | null;
  register_kind?: string | null;
  eligibility?: { who?: string | null; team?: string | null; note?: string | null } | null;
  tracks?: string[];
  tags?: string[];
  domains?: string[];
  answer?: string | null;
  officiality?: string | null;
  cn_friendly?: string | null;
}

interface HsdResponse {
  updated_at?: string;
  total?: number;
  results?: HsdRecord[];
}

/** hackathon.com.cn domain labels → our category slugs. */
const DOMAIN_MAP: Record<string, string[]> = {
  "AI/大模型": ["ai"],
  "教育/学生": ["education"],
  "企业/商业": ["enterprise"],
  "Web/开发者工具": ["devtools"],
  "社会公益": ["social"],
  "安全": ["security"],
  "艺术/创意": ["design"],
  "游戏": ["gaming"],
  "区块链/Web3": ["web3"],
  "健康/医疗": ["health"],
  "硬件/具身": ["hardware"],
};

function mapLifecycleMode(m: string | null | undefined): Mode {
  const v = (m ?? "").toLowerCase();
  if (v === "online") return "online";
  if (v === "offline" || v === "in-person" || v === "onsite") return "offline";
  if (v === "hybrid") return "hybrid";
  return "unknown";
}

function mapDeadlineKind(k: string | null | undefined): "submission" | "registration" | "rolling" | "unknown" {
  if (!k) return "unknown";
  if (k === "registration" || k === "registration_closes_on_event_day" || k === "review_until_full") return "registration";
  if (k === "submission") return "submission";
  if (k === "rolling") return "rolling";
  return "unknown";
}

function mapEligibility(r: HsdRecord): { keys: EligibilityKey[]; raw: string | null } {
  const who = r.eligibility?.who ?? "";
  const team = r.eligibility?.team ?? "";
  const note = r.eligibility?.note ?? "";
  const rawBits = [who, team, note].filter(Boolean).join(" · ");
  const keys = new Set<EligibilityKey>();
  const t = `${who} ${r.name}`;
  if (/高校|学生|大学生|在校|高校学生|campus|university|college|student/i.test(t)) keys.add("students");
  if (/高中|中学生|青少年|中小学|school/i.test(t)) keys.add("high_school");
  if (/开发者|工程师|企业|职场|专业|从业|designer|产品经理|professionals?/i.test(t)) keys.add("professionals");
  if (/女性|多元|无障碍|diversity|women/i.test(t)) keys.add("diversity");
  if (keys.size === 0) keys.add("open");
  return { keys: [...keys], raw: rawBits || null };
}

export async function fetchHackathonCom(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.url as string, {
    accept: "application/json",
    timeoutMs: 90000,
  });
  const data = JSON.parse(res.text) as HsdResponse;
  const all = data.results ?? [];
  const nowMs = ctx.now.getTime();
  const windowDays = Number(SOURCE.adapterConfig.keepFutureWindowDays ?? 14);
  const out: RecordDraft[] = [];

  for (const r of all) {
    if (!r.name || !r.id) continue;
    // Keep records whose end / deadline / start is recent or future; the dataset is mostly historical.
    const endT = Date.parse(r.end ?? "") || Date.parse(r.deadline ?? "") || Date.parse(r.start ?? "") || 0;
    const isOngoing = r.lifecycle === "recruiting" || r.lifecycle === "ongoing";
    if (!isOngoing && (!endT || endT < nowMs - windowDays * 86_400_000)) continue;
    out.push(mapRecord(r, ctx.now));
  }
  ctx.log(`hackathon.com dataset: ${all.length} records, kept ${out.length} active/recent`);
  return out;
}

function mapRecord(r: HsdRecord, now: Date): RecordDraft {
  const startAt = toIso(r.start);
  const endAt = toIso(r.end);
  const regDeadline = r.deadline ? toIso(r.deadline) : null;
  const mode = mapLifecycleMode(r.mode);
  const cityRaw = r.city?.trim() || null;
  const geo = mode === "online" ? null : resolveLocation(cityRaw);
  const prize = parsePrizeText(r.prize ?? r.prizes_note ?? null, "CNY");
  const el = mapEligibility(r);
  const team = inferTeam(r.eligibility?.team ?? null);
  const domains = r.domains ?? [];
  const categories = [...new Set(domains.flatMap((d) => DOMAIN_MAP[d] ?? []))];
  const description = [r.answer, r.prizes_note ? `奖金：${r.prizes_note}` : null].filter(Boolean).join("\n");
  const isZh = /[\u4e00-\u9fff]/.test(r.name);

  return {
    sourceId: SOURCE.id,
    externalId: r.id,
    sourceUrl: r.url || r.register_url || SOURCE.homepage,
    applyUrl: r.register_url || r.url || null,
    title: r.name,
    summary: r.answer ? cleanText(r.answer) : null,
    description: description ? cleanText(description)?.slice(0, 3000) ?? null : null,
    organizer: r.organizer ?? null,
    organizerUrl: null,
    startAt,
    endAt,
    startDate: startAt ? toDateOnly(startAt) : r.start ? r.start.slice(0, 10) : null,
    endDate: endAt ? toDateOnly(endAt) : r.end ? r.end.slice(0, 10) : null,
    regDeadline,
    deadlineKind: mapDeadlineKind(r.deadline_kind),
    mode,
    cityZh: geo?.cityZh ?? (mode !== "online" ? cityRaw : null),
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? null,
    country: geo?.country ?? (r.country === "cn" ? "中国" : r.country === "overseas" ? null : null),
    countryCode: geo?.countryCode ?? (r.country === "cn" ? "CN" : null),
    continent: geo?.continent ?? null,
    venue: mode !== "online" ? cityRaw : null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geoConfidence: geo?.confidence ?? 0,
    prizeRaw: r.prize ? cleanText(r.prize) : null,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    teamMin: team.min,
    teamMax: team.max,
    teamRaw: r.eligibility?.team ?? team.raw,
    eligibilityRaw: el.raw,
    eligibility: el.keys,
    tracks: r.tracks ?? [],
    categories,
    tags: [...(r.tags ?? []), ...(domains ?? [])].slice(0, 16),
    coverImage: null,
    sourceStatusRaw: [r.lifecycle, r.confidence, r.cn_friendly].filter(Boolean).join(" / ") || null,
    locale: isZh ? "zh" : "en",
    verifiedAt: r.verified_at ? toIso(r.verified_at) ?? now.toISOString() : now.toISOString(),
  };
}

export type { NormalizedRecord };

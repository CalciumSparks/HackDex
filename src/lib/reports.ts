/**
 * Public data reports & rankings (Phase 3 · Platform).
 *
 * Everything here is computed deterministically from the live index at a given `now`:
 *   - computeRankings(db, now)              → leaderboards (prize / closing soon / cross-source / cities / categories / sources)
 *   - computeReport(db, now, periodKey)     → monthly snapshot { stats, markdown }
 *   - saveReport(db, report)                → UPSERT into digest_runs (kind='monthly')
 *   - getLatestReport / getReport / listReports
 *   - renderReportMarkdown(report)          → markdown string (already part of computeReport)
 */
import type { DatabaseSync } from "node:sqlite";
import { computeStatus, isLiveStatus } from "./status";
import { categoryLabel, MODE_LABELS, type Mode } from "./taxonomy";
import { countryByCode } from "./geo";
import { formatCny } from "./money";

const DAY_MS = 86_400_000;
const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const REPORT_KIND = "monthly";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RankingEventItem {
  id: number;
  slug: string;
  title: string;
  start_date: string | null;
  reg_deadline: string | null;
  status: string;
  days_left: number | null;
  prize_cny: number | null;
  source_count: number;
  city: string | null;
  country_code: string | null;
  mode: string;
  categories: string[];
  quality_score: number | null;
  /** The number that defines the ordering for this leaderboard. */
  metric: number;
}

export interface RankingCityItem {
  city: string;
  label: string;
  country_code: string | null;
  count: number;
}

export interface RankingCategoryItem {
  key: string;
  label: string;
  count: number;
  share: number;
}

export interface RankingSourceItem {
  source_id: string;
  name: string;
  records: number;
  events: number;
  cross_checked: number;
}

export interface Rankings {
  /** Live events with a known cash prize, highest CNY equivalent first. */
  topPrize: RankingEventItem[];
  /** Live, still-registerable events with the nearest deadline first. */
  closingSoon: RankingEventItem[];
  /** Active events confirmed by the largest number of independent sources. */
  mostSources: RankingEventItem[];
  topCities: RankingCityItem[];
  topCategories: RankingCategoryItem[];
  topSources: RankingSourceItem[];
}

export interface Bucket {
  key: string;
  label: string;
  count: number;
  share: number;
}

export interface SourceStat {
  source_id: string;
  name: string;
  records: number;
  events: number;
  cross_checked: number;
}

export interface ReportStats {
  periodKey: string;
  generatedAt: string;
  /** Active canonical events in the index at generation time. */
  totalActive: number;
  /** Currently actionable (open / closing soon / upcoming / ongoing). */
  liveNow: number;
  /** Active canonical events whose start_date falls in this period. */
  startingInMonth: number;
  /** Events first ingested (created_at) during this period. */
  createdInMonth: number;
  endedCount: number;
  closedCount: number;
  /** Distributions are over currently live events (actionable index). */
  byCategory: Bucket[];
  byMode: Bucket[];
  byCountry: Bucket[];
  byFee: { free: number; paid: number; unknown: number; knownShare: number };
  bySource: SourceStat[];
  deadline: { within7: number; within14: number; within30: number; overdue: number; noDeadline: number };
  avgQuality: number | null;
  multiSourceCount: number;
  multiSourceShare: number;
  autoMergedCount: number;
  manualMergedCount: number;
  reviewQueuePending: number;
  prizeCount: number;
  avgPrizeCny: number | null;
  medianPrizeCny: number | null;
  totalPrizeCny: number;
  citiesCount: number;
  countriesCount: number;
  sourcesCount: number;
}

export interface Report {
  periodKey: string;
  generatedAt: string;
  stats: ReportStats;
  markdown: string;
}

export interface StoredReport extends Report {
  kind: string;
  /** When the snapshot row was written (updated on re-run). */
  createdAt: string;
}

export interface ReportListItem {
  periodKey: string;
  createdAt: string;
  generatedAt: string;
  totalActive: number;
  liveNow: number;
  avgQuality: number | null;
  startingInMonth: number;
  createdInMonth: number;
}

export class ReportPeriodError extends Error {}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isValidPeriod(period: string): boolean {
  return PERIOD_RE.test(period);
}

/** Current month key in UTC, e.g. "2026-12". */
export function currentPeriodKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function monthBounds(periodKey: string): { startIso: string; endIso: string; startDate: string; endDate: string } {
  const m = periodKey.match(PERIOD_RE);
  if (!m) throw new ReportPeriodError(`Invalid period key: ${periodKey} (expected YYYY-MM)`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const startDate = `${periodKey}-01`;
  // Last calendar day of the month, expressed as YYYY-MM-DD (end is exclusive in comparisons).
  const lastDay = new Date(Date.UTC(nextYear, nextMonth - 1, 0)).getUTCDate();
  const endDate = `${periodKey}-${String(lastDay).padStart(2, "0")}`;
  return {
    startIso: `${startDate}T00:00:00.000Z`,
    endIso: `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00.000Z`,
    startDate,
    endDate,
  };
}

interface EventRowLite {
  id: number;
  slug: string;
  title: string;
  mode: string;
  city: string | null;
  country_code: string | null;
  start_at: string | null;
  end_at: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  reg_start_at: string | null;
  prize_cny: number | null;
  cost: string;
  fee_cny: number | null;
  source_count: number;
  quality_score: number | null;
  created_at: string;
}

interface LoadedEvent extends EventRowLite {
  status: string;
  days_left: number | null;
  categories: string[];
  sources: string[];
}

function loadEvents(db: DatabaseSync, now: Date): LoadedEvent[] {
  const rows = db
    .prepare(
      `SELECT id, slug, title, mode, city, country_code, start_at, end_at, start_date, end_date, reg_deadline, reg_start_at,
              prize_cny, cost, fee_cny, source_count, quality_score, created_at
       FROM events WHERE is_active = 1 AND merged_into IS NULL`,
    )
    .all() as unknown as EventRowLite[];
  const catRows = db.prepare("SELECT event_id, category FROM event_categories").all() as unknown as { event_id: number; category: string }[];
  const cats = new Map<number, string[]>();
  for (const r of catRows) {
    const arr = cats.get(r.event_id);
    if (arr) arr.push(r.category);
    else cats.set(r.event_id, [r.category]);
  }
  const srcRows = db.prepare("SELECT event_id, source_id FROM event_sources WHERE is_active = 1").all() as unknown as { event_id: number; source_id: string }[];
  const srcs = new Map<number, string[]>();
  for (const r of srcRows) {
    const arr = srcs.get(r.event_id);
    if (arr) arr.push(r.source_id);
    else srcs.set(r.event_id, [r.source_id]);
  }
  return rows.map((r) => {
    const st = computeStatus(r, now);
    return {
      ...r,
      status: st.status,
      days_left: st.daysLeft,
      categories: (cats.get(r.id) ?? []).sort(),
      sources: srcs.get(r.id) ?? [],
    };
  });
}

function isLive(e: { status: string }): boolean {
  return isLiveStatus(e.status as Parameters<typeof isLiveStatus>[0]) && e.status !== "closed";
}

/** Timestamp (ms) of the registration/start deadline used for "closing soon" ordering. */
function eventDeadlineMs(e: Pick<EventRowLite, "reg_deadline" | "start_at" | "start_date">): number | null {
  const iso = e.reg_deadline ?? e.start_at ?? (e.start_date ? `${e.start_date}T00:00:00Z` : null);
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function share(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 1000) / 1000 : 0;
}

function pct(n: number, total: number): string {
  if (total <= 0) return "0%";
  return `${((n / total) * 100).toFixed(1)}%`;
}

function toRankingItem(e: LoadedEvent, metric: number): RankingEventItem {
  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    start_date: e.start_date,
    reg_deadline: e.reg_deadline,
    status: e.status,
    days_left: e.days_left,
    prize_cny: e.prize_cny,
    source_count: e.source_count,
    city: e.city,
    country_code: e.country_code,
    mode: e.mode,
    categories: e.categories,
    quality_score: e.quality_score,
    metric: Math.round(metric * 100) / 100,
  };
}

/** Strip markdown/table-breaking characters from free-text values placed inside tables. */
function mdCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return String(v)
    .replace(/[\r\n]+/g, " ")
    .replace(/\|/g, "／")
    .replace(/[<>]/g, "")
    .trim();
}

function countryLabel(code: string | null): string {
  if (!code) return "未知";
  return countryByCode(code)?.zh ?? code.toUpperCase();
}

function modeZh(mode: string): string {
  return MODE_LABELS[mode as Mode]?.zh ?? mode;
}

// ---------------------------------------------------------------------------
// Rankings
// ---------------------------------------------------------------------------

export function computeRankings(db: DatabaseSync, now: Date = new Date()): Rankings {
  const events = loadEvents(db, now);
  const live = events.filter(isLive);

  // 1) 奖金最高 Top 10 — live events with a known positive cash prize (CNY equivalent).
  const prizePool = live.filter((e) => e.prize_cny !== null && e.prize_cny > 0);
  const topPrizePool = prizePool.length >= 10 ? prizePool : [...events].filter((e) => e.prize_cny !== null && (e.prize_cny ?? 0) > 0 && e.status !== "ended");
  const topPrize = topPrizePool
    .sort((a, b) => (b.prize_cny ?? 0) - (a.prize_cny ?? 0) || (b.quality_score ?? 0) - (a.quality_score ?? 0) || a.id - b.id)
    .slice(0, 10)
    .map((e) => toRankingItem(e, e.prize_cny ?? 0));

  // 2) 即将截止 Top 10 — live, still-registerable events with the nearest deadline.
  const closingSoon = live
    .filter((e) => e.status !== "ongoing" && e.days_left !== null && e.days_left >= 0)
    .map((e) => ({ e, dl: eventDeadlineMs(e) }))
    .filter((x): x is { e: LoadedEvent; dl: number } => x.dl !== null)
    .sort((a, b) => a.dl - b.dl || (b.e.quality_score ?? 0) - (a.e.quality_score ?? 0) || a.e.id - b.e.id)
    .slice(0, 10)
    .map(({ e }) => toRankingItem(e, e.days_left ?? 0));

  // 3) 多源印证 Top 10 — events carried by the most independent sources (live first).
  const multiLive = live.filter((e) => e.source_count > 1);
  const multiPool = multiLive.length >= 10 ? multiLive : events.filter((e) => e.source_count > 1);
  const mostSources = multiPool
    .sort((a, b) => b.source_count - a.source_count || (b.quality_score ?? 0) - (a.quality_score ?? 0) || b.id - a.id)
    .slice(0, 10)
    .map((e) => toRankingItem(e, e.source_count));

  // 4) 热门城市 (live events with a physical city).
  const cityCount = new Map<string, { count: number; cc: string | null }>();
  for (const e of live) {
    if (!e.city) continue;
    const cur = cityCount.get(e.city);
    if (cur) cur.count += 1;
    else cityCount.set(e.city, { count: 1, cc: e.country_code });
  }
  const topCities: RankingCityItem[] = [...cityCount.entries()]
    .map(([city, v]) => ({ city, label: city, country_code: v.cc, count: v.count }))
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, "zh"))
    .slice(0, 10);

  // 5) 热门赛道 (live events; an event counts once per category).
  const catCount = new Map<string, number>();
  for (const e of live) {
    for (const c of new Set(e.categories)) catCount.set(c, (catCount.get(c) ?? 0) + 1);
  }
  const topCategories: RankingCategoryItem[] = [...catCount.entries()]
    .map(([key, count]) => ({ key, label: categoryLabel(key).zh, count, share: share(count, live.length) }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, 10);

  // 6) 来源贡献 (live events; records vs. cross-checked events).
  const srcNames = new Map(
    (db.prepare("SELECT id, name FROM sources").all() as unknown as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );
  const srcAgg = new Map<string, { records: number; events: number; cross: number }>();
  for (const e of live) {
    for (const sid of new Set(e.sources)) {
      const cur = srcAgg.get(sid) ?? { records: 0, events: 0, cross: 0 };
      cur.records += 1;
      cur.events += 1;
      if (e.source_count > 1) cur.cross += 1;
      srcAgg.set(sid, cur);
    }
  }
  const topSources: RankingSourceItem[] = [...srcAgg.entries()]
    .map(([sid, v]) => ({ source_id: sid, name: srcNames.get(sid) ?? sid, records: v.records, events: v.events, cross_checked: v.cross }))
    .sort((a, b) => b.events - a.events || a.source_id.localeCompare(b.source_id))
    .slice(0, 10);

  return { topPrize, closingSoon, mostSources, topCities, topCategories, topSources };
}

// ---------------------------------------------------------------------------
// Monthly report
// ---------------------------------------------------------------------------

export function computeStats(db: DatabaseSync, now: Date, periodKey: string): ReportStats {
  const bounds = monthBounds(periodKey);
  const events = loadEvents(db, now);
  const live = events.filter(isLive);

  const liveNow = live.length;
  const startingInMonth = events.filter((e) => e.start_date !== null && e.start_date.slice(0, 7) === periodKey).length;
  const createdInMonth = events.filter((e) => {
    const t = e.created_at;
    return t >= bounds.startIso && t < bounds.endIso;
  }).length;
  const endedCount = events.filter((e) => e.status === "ended").length;
  const closedCount = events.filter((e) => e.status === "closed").length;

  // byCategory (top 8, live events)
  const catMap = new Map<string, number>();
  for (const e of live) for (const c of new Set(e.categories)) catMap.set(c, (catMap.get(c) ?? 0) + 1);
  const byCategory: Bucket[] = [...catMap.entries()]
    .map(([key, count]) => ({ key, label: categoryLabel(key).zh, count, share: share(count, liveNow) }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, 8);

  // byMode
  const modeMap = new Map<string, number>();
  for (const e of live) modeMap.set(e.mode, (modeMap.get(e.mode) ?? 0) + 1);
  const byMode: Bucket[] = (["online", "offline", "hybrid", "unknown"] as const)
    .map((m) => ({ key: m, label: modeZh(m), count: modeMap.get(m) ?? 0, share: share(modeMap.get(m) ?? 0, liveNow) }))
    .filter((b) => b.count > 0);

  // byCountry (top 8, live events with a country code)
  const ccMap = new Map<string, number>();
  for (const e of live) if (e.country_code) ccMap.set(e.country_code, (ccMap.get(e.country_code) ?? 0) + 1);
  const byCountry: Bucket[] = [...ccMap.entries()]
    .map(([key, count]) => ({ key, label: countryLabel(key), count, share: share(count, liveNow) }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, 8);

  // byFee
  let free = 0;
  let paid = 0;
  let unknown = 0;
  for (const e of live) {
    if (e.cost === "free") free++;
    else if (e.cost === "paid") paid++;
    else unknown++;
  }
  const byFee = { free, paid, unknown, knownShare: share(free + paid, liveNow) };

  // bySource (records contributed to live events, and how many events are cross-checked)
  const srcNames = new Map(
    (db.prepare("SELECT id, name FROM sources").all() as unknown as { id: string; name: string }[]).map((s) => [s.id, s.name]),
  );
  const srcAgg = new Map<string, { records: number; events: number; cross: number }>();
  for (const e of live) {
    for (const sid of new Set(e.sources)) {
      const cur = srcAgg.get(sid) ?? { records: 0, events: 0, cross: 0 };
      cur.records += 1;
      cur.events += 1;
      if (e.source_count > 1) cur.cross += 1;
      srcAgg.set(sid, cur);
    }
  }
  const bySource: SourceStat[] = [...srcAgg.entries()]
    .map(([sid, v]) => ({ source_id: sid, name: srcNames.get(sid) ?? sid, records: v.records, events: v.events, cross_checked: v.cross }))
    .sort((a, b) => b.events - a.events || a.source_id.localeCompare(b.source_id));

  // Deadline buckets (live, not-yet-started events; within N days is cumulative).
  let within7 = 0;
  let within14 = 0;
  let within30 = 0;
  let overdue = 0;
  let noDeadline = 0;
  for (const e of live) {
    if (e.status === "ongoing") continue;
    const dl = eventDeadlineMs(e);
    if (dl === null) {
      noDeadline++;
      continue;
    }
    const d = Math.ceil((dl - now.getTime()) / DAY_MS);
    if (d < 0) overdue++;
    else {
      if (d <= 30) within30++;
      if (d <= 14) within14++;
      if (d <= 7) within7++;
    }
  }

  // Quality + prizes (live events)
  const qualities = live.map((e) => e.quality_score).filter((q): q is number => q !== null && Number.isFinite(q));
  const avgQuality = qualities.length > 0 ? Math.round((qualities.reduce((a, b) => a + b, 0) / qualities.length) * 10) / 10 : null;
  const multiSourceCount = live.filter((e) => e.source_count > 1).length;
  const multiSourceShare = share(multiSourceCount, liveNow);

  const prizes = live.map((e) => e.prize_cny).filter((p): p is number => p !== null && p > 0);
  const totalPrizeCny = prizes.reduce((a, b) => a + b, 0);
  const avgPrizeCny = prizes.length > 0 ? Math.round(totalPrizeCny / prizes.length) : null;
  const medianPrizeCny = median(prizes);

  const autoMergedCount = (db.prepare("SELECT COUNT(*) AS n FROM merge_log WHERE method = 'auto'").get() as { n: number }).n;
  const manualMergedCount = (db.prepare("SELECT COUNT(*) AS n FROM merge_log WHERE method != 'auto'").get() as { n: number }).n;
  const reviewQueuePending = (db.prepare("SELECT COUNT(*) AS n FROM merge_candidates WHERE decision = 'pending'").get() as { n: number }).n;

  const citiesCount = new Set(live.map((e) => e.city).filter((c): c is string => !!c)).size;
  const countriesCount = new Set(live.map((e) => e.country_code).filter((c): c is string => !!c)).size;
  const sourcesCount = bySource.length;

  return {
    periodKey,
    generatedAt: now.toISOString(),
    totalActive: events.length,
    liveNow,
    startingInMonth,
    createdInMonth,
    endedCount,
    closedCount,
    byCategory,
    byMode,
    byCountry,
    byFee,
    bySource,
    deadline: { within7, within14, within30, overdue, noDeadline },
    avgQuality,
    multiSourceCount,
    multiSourceShare,
    autoMergedCount,
    manualMergedCount,
    reviewQueuePending,
    prizeCount: prizes.length,
    avgPrizeCny,
    medianPrizeCny,
    totalPrizeCny,
    citiesCount,
    countriesCount,
    sourcesCount,
  };
}

/** Render the monthly report markdown (Chinese). Safe to store and render via ReportMarkdown. */
export function renderReportMarkdown(stats: ReportStats, rankings: Rankings): string {
  const s = stats;
  const live = s.liveNow;
  const lines: string[] = [];
  const push = (...xs: string[]) => lines.push(...xs);

  push(`## 一、核心指标`);
  push("");
  push(`> 统计周期 ${s.periodKey}（UTC）· 生成时间 ${s.generatedAt} · 分布类指标以当前可报名 / 进行中的 ${live} 场活跃赛事为口径。`);
  push("");
  push(`| 指标 | 数值 | 说明 |`);
  push(`| --- | --- | --- |`);
  push(`| 活跃 canonical 赛事 | ${s.totalActive} | 去重合并后的有效条目总数 |`);
  push(`| 当前可报名 / 进行中 | ${s.liveNow} | 状态为报名中、即将截止、即将开放或进行中 |`);
  push(`| 本月开始赛事 | ${s.startingInMonth} | 开始日期落在 ${s.periodKey} |`);
  push(`| 本月新增收录 | ${s.createdInMonth} | 首次入库时间落在 ${s.periodKey} |`);
  push(`| 已结束 / 报名已截止 | ${s.endedCount} / ${s.closedCount} | 按当前时间实时推导 |`);
  push(`| 平均信息质量分 | ${s.avgQuality !== null ? s.avgQuality : "—"} | 满分 100，衡量字段完整度与可核验度 |`);
  push(`| 多源交叉印证 | ${s.multiSourceCount}（${pct(s.multiSourceCount, live)}） | 被 2 个及以上独立来源同时收录 |`);
  push("");
  push(`## 二、赛道分布`);
  push("");
  if (s.byCategory.length === 0) {
    push(`- 当前可报名赛事暂无赛道分类数据。`);
  } else {
    push(`| 排名 | 赛道 | 赛事数 | 占比 |`);
    push(`| --- | --- | --- | --- |`);
    s.byCategory.forEach((c, i) => push(`| ${i + 1} | ${mdCell(c.label)} | ${c.count} | ${pct(c.count, live)} |`));
    const top = s.byCategory[0];
    push("");
    push(`- 最热门赛道是 **${mdCell(top.label)}**，共 ${top.count} 场活跃赛事（${pct(top.count, live)}）。`);
    if (s.byCategory[1]) push(`- 第二、第三位分别是 ${mdCell(s.byCategory[1].label)}（${s.byCategory[1].count} 场）与 ${mdCell(s.byCategory[2]?.label ?? "—")}（${s.byCategory[2]?.count ?? 0} 场）。`);
    push(`- 一场赛事可同时属于多个赛道，因此各项占比之和可能超过 100%。`);
  }
  push("");
  push(`## 三、线上 / 线下`);
  push("");
  if (s.byMode.length === 0) {
    push(`- 暂无形式数据。`);
  } else {
    push(`| 形式 | 赛事数 | 占比 |`);
    push(`| --- | --- | --- |`);
    for (const m of s.byMode) push(`| ${mdCell(m.label)} | ${m.count} | ${pct(m.count, live)} |`);
  }
  push("");
  push(`## 四、国家与地区 Top 8`);
  push("");
  if (s.byCountry.length === 0) {
    push(`- 暂无国家与地区数据。`);
  } else {
    push(`| 国家 / 地区 | 赛事数 | 占比 |`);
    push(`| --- | --- | --- |`);
    for (const c of s.byCountry) push(`| ${mdCell(c.label)} | ${c.count} | ${pct(c.count, live)} |`);
    push("");
    push(`- 活跃赛事覆盖 ${s.countriesCount} 个国家与地区、${s.citiesCount} 个城市；线上赛事不计入城市榜。`);
  }
  push("");
  push(`## 五、报名费情况`);
  push("");
  push(`| 类型 | 赛事数 | 占比 |`);
  push(`| --- | --- | --- |`);
  push(`| 免费 | ${s.byFee.free} | ${pct(s.byFee.free, live)} |`);
  push(`| 收费 | ${s.byFee.paid} | ${pct(s.byFee.paid, live)} |`);
  push(`| 未注明 | ${s.byFee.unknown} | ${pct(s.byFee.unknown, live)} |`);
  push("");
  push(`- ${s.byFee.knownShare > 0 ? `已知费用情况的赛事中，免费占比约 ${pct(s.byFee.free, s.byFee.free + s.byFee.paid)}；` : ""}「未注明」表示来源页面未公布或无法判定，不代表免费。`);
  push("");
  push(`## 六、截止窗口`);
  push("");
  push(`| 窗口 | 赛事数 |`);
  push(`| --- | --- |`);
  push(`| 7 天内截止 | ${s.deadline.within7} |`);
  push(`| 14 天内截止 | ${s.deadline.within14} |`);
  push(`| 30 天内截止 | ${s.deadline.within30} |`);
  push(`| 截止时间待定 | ${s.deadline.noDeadline} |`);
  push(`| 已过截止但尚未结束 | ${s.deadline.overdue} |`);
  push("");
  push(`- 窗口按报名截止时间计算（缺失时回退到开始时间），14 天与 30 天为累计口径。`);
  push("");
  push(`## 七、数据源覆盖`);
  push("");
  if (s.bySource.length === 0) {
    push(`- 暂无来源数据。`);
  } else {
    push(`| 来源 | 活跃记录 | 覆盖赛事 | 多源印证 |`);
    push(`| --- | --- | --- | --- |`);
    for (const src of s.bySource) push(`| ${mdCell(src.name)} | ${src.records} | ${src.events} | ${src.cross_checked} |`);
    push("");
    push(`- 共 ${s.sourcesCount} 个来源为当前活跃赛事提供记录；同一场赛事被多个来源同时收录时只保留一条 canonical 条目。`);
  }
  push("");
  push(`## 八、奖金与数据质量`);
  push("");
  push(`- 已知现金奖金的活跃赛事 ${s.prizeCount} 场，奖池合计约 ¥${formatCny(s.totalPrizeCny) || "0"}。`);
  push(`- 平均奖金约 ¥${s.avgPrizeCny !== null ? formatCny(s.avgPrizeCny) : "—"}，中位数约 ¥${s.medianPrizeCny !== null ? formatCny(s.medianPrizeCny) : "—"}（按参考汇率折算人民币，仅供参考）。`);
  push(`- 已自动合并重复记录 ${s.autoMergedCount} 条，人工合并 ${s.manualMergedCount} 条；待人工审核的疑似重复 ${s.reviewQueuePending} 条。`);
  if (rankings.topPrize.length > 0) {
    push("");
    push(`### 奖金最高 Top 5（生成时快照）`);
    push("");
    push(`| 排名 | 赛事 | 奖金（人民币折算） |`);
    push(`| --- | --- | --- |`);
    rankings.topPrize.slice(0, 5).forEach((e, i) => push(`| ${i + 1} | ${mdCell(e.title)} | ¥${formatCny(e.prize_cny) || "—"} |`));
  }
  if (rankings.closingSoon.length > 0) {
    push("");
    push(`### 即将截止 Top 5（生成时快照）`);
    push("");
    push(`| 排名 | 赛事 | 剩余天数 |`);
    push(`| --- | --- | --- |`);
    rankings.closingSoon.slice(0, 5).forEach((e, i) => push(`| ${i + 1} | ${mdCell(e.title)} | ${e.days_left !== null ? `${e.days_left} 天` : "—"} |`));
  }
  push("");
  push(`## 九、口径说明`);
  push("");
  push(`- 所有状态由当前时间实时推导：报名中、即将截止（≤3 天）、即将开放、进行中、报名已截止、已结束。`);
  push(`- 「活跃 canonical 赛事」指启用且未被合并的条目；去重由多源标题、日期与主办方交叉印证完成。`);
  push(`- 分布类表格（赛道、形式、国家、报名费、截止窗口、奖金、质量分）仅统计当前可报名的活跃赛事。`);
  push(`- 奖金按固定参考汇率折算为人民币，非现金奖励不计入；报名费以来源页面明确写明的金额为准。`);
  push(`- 具备 MCP / JSON API：\`/api/reports/latest\` 与 \`/api/reports/{YYYY-MM}\`。`);

  return lines.join("\n") + "\n";
}

export function computeReport(db: DatabaseSync, now: Date = new Date(), periodKey: string = currentPeriodKey(now)): Report {
  const stats = computeStats(db, now, periodKey);
  const rankings = computeRankings(db, now);
  return {
    periodKey,
    generatedAt: stats.generatedAt,
    stats,
    markdown: renderReportMarkdown(stats, rankings),
  };
}

// ---------------------------------------------------------------------------
// Persistence (digest_runs)
// ---------------------------------------------------------------------------

export function saveReport(db: DatabaseSync, report: Report): { id: number; createdAt: string } {
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO digest_runs (kind, period_key, stats, report_md, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(kind, period_key) DO UPDATE SET
       stats = excluded.stats,
       report_md = excluded.report_md,
       created_at = excluded.created_at`,
  ).run(REPORT_KIND, report.periodKey, JSON.stringify(report.stats), report.markdown, createdAt);
  const row = db.prepare("SELECT id, created_at FROM digest_runs WHERE kind = ? AND period_key = ?").get(REPORT_KIND, report.periodKey) as
    | { id: number; created_at: string }
    | undefined;
  return { id: row?.id ?? 0, createdAt: row?.created_at ?? createdAt };
}

interface DigestRow {
  id: number;
  kind: string;
  period_key: string;
  stats: string;
  report_md: string | null;
  created_at: string;
}

function rowToReport(r: DigestRow): StoredReport {
  let stats: ReportStats;
  try {
    stats = JSON.parse(r.stats) as ReportStats;
  } catch {
    stats = { periodKey: r.period_key, generatedAt: r.created_at } as ReportStats;
  }
  return {
    kind: r.kind,
    periodKey: r.period_key,
    generatedAt: stats.generatedAt ?? r.created_at,
    createdAt: r.created_at,
    stats: { ...stats, periodKey: stats.periodKey ?? r.period_key },
    markdown: r.report_md ?? "",
  };
}

export function getLatestReport(db: DatabaseSync): StoredReport | null {
  const r = db
    .prepare("SELECT id, kind, period_key, stats, report_md, created_at FROM digest_runs WHERE kind = ? ORDER BY period_key DESC, id DESC LIMIT 1")
    .get(REPORT_KIND) as unknown as DigestRow | undefined;
  return r ? rowToReport(r) : null;
}

export function getReport(db: DatabaseSync, periodKey: string): StoredReport | null {
  if (!isValidPeriod(periodKey)) return null;
  const r = db
    .prepare("SELECT id, kind, period_key, stats, report_md, created_at FROM digest_runs WHERE kind = ? AND period_key = ? LIMIT 1")
    .get(REPORT_KIND, periodKey) as unknown as DigestRow | undefined;
  return r ? rowToReport(r) : null;
}

export function listReports(db: DatabaseSync): ReportListItem[] {
  const rows = db
    .prepare("SELECT period_key, stats, created_at FROM digest_runs WHERE kind = ? ORDER BY period_key DESC")
    .all(REPORT_KIND) as unknown as { period_key: string; stats: string; created_at: string }[];
  return rows.map((r) => {
    let stats: Partial<ReportStats> = {};
    try {
      stats = JSON.parse(r.stats) as Partial<ReportStats>;
    } catch {
      /* ignore malformed stats */
    }
    return {
      periodKey: r.period_key,
      createdAt: r.created_at,
      generatedAt: stats.generatedAt ?? r.created_at,
      totalActive: stats.totalActive ?? 0,
      liveNow: stats.liveNow ?? 0,
      avgQuality: stats.avgQuality ?? null,
      startingInMonth: stats.startingInMonth ?? 0,
      createdInMonth: stats.createdInMonth ?? 0,
    };
  });
}

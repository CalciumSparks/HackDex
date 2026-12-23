import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getIndexStats } from "@/lib/search";
import {
  computeRankings,
  computeReport,
  currentPeriodKey,
  getLatestReport,
  listReports,
  type RankingEventItem,
  type ReportStats,
  type StoredReport,
} from "@/lib/reports";
import { ReportMarkdown } from "@/components/ReportMarkdown";
import { formatCny, formatDateZh, modeLabel, statusLabel } from "@/lib/format";
import { categoryLabel } from "@/lib/taxonomy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "数据报告与排行榜",
  description:
    "HackDex 基于实时索引生成的公开数据报告与排行榜：奖金最高、即将截止、多源交叉印证、热门城市与赛道，以及按月归档的月度数据报告。",
};

const BAR_COLOR = "#257de0";

export default function ReportsPage() {
  const db = getDb();
  const now = new Date();
  const periodKey = currentPeriodKey(now);

  // Prefer the persisted snapshot for the current period; compute on the fly when absent.
  // Never persist lazily from a page render — the CLI (`npm run digest`) owns snapshots.
  let report: StoredReport | null = getLatestReport(db);
  if (!report || report.periodKey !== periodKey) {
    const fresh = computeReport(db, now, periodKey);
    const freshReport = { ...fresh, kind: "monthly", createdAt: now.toISOString() };
    report = freshReport;
  }

  const rankings = computeRankings(db, now);
  const archive = listReports(db);
  const stats = report.stats;
  const indexStats = getIndexStats(db, now);
  const live = stats.liveNow;

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6">
      {/* Header */}
      <header className="border-b border-line pb-6 pt-8">
        <nav aria-label="面包屑" className="mb-3 flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
          <Link href="/" className="hover:text-ink">发现</Link>
          <span aria-hidden>/</span>
          <span className="text-muted">数据报告</span>
        </nav>
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Data reports &amp; rankings</div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.02em] sm:text-[36px]">数据报告与排行榜</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted">
          HackDex 从 <b className="font-semibold text-ink">{indexStats.sources}</b> 个公开来源持续采集、去重合并，
          当前索引 <b className="font-semibold text-ink">{stats.totalActive}</b> 场规范化赛事。以下排行榜与月度报告由索引实时计算，
          统计口径公开、可复核；你可以在 <Link href="/sources" className="font-medium text-ink underline decoration-line-strong hover:text-accent">数据源与方法论</Link> 页查看采集与合并规则。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Link href="/" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">浏览全部赛事</Link>
          <Link href="/calendar" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">看日历</Link>
          <a href="/api/reports/latest" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">JSON API</a>
          <span className="ml-1 font-mono text-[11.5px] text-faint">快照周期 {report.periodKey} · 生成于 {formatDateZh(report.generatedAt.slice(0, 10))}</span>
        </div>
      </header>

      {/* KPI row */}
      <section aria-label="核心指标" className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line lg:grid-cols-5">
        <Kpi value={String(stats.totalActive)} label="活跃 canonical 赛事" hint="去重后的有效条目" />
        <Kpi value={String(stats.liveNow)} label="当前可报名 / 进行中" hint="实时推导状态" accent />
        <Kpi value={String(stats.multiSourceCount)} label="多源交叉印证" hint={`占活跃赛事 ${Math.round(stats.multiSourceShare * 1000) / 10}%`} />
        <Kpi value={stats.avgQuality !== null ? String(stats.avgQuality) : "—"} label="平均信息质量分" hint="满分 100" />
        <Kpi value={stats.medianPrizeCny !== null ? `¥${formatCny(stats.medianPrizeCny)}` : "—"} label="奖金中位数" hint="按参考汇率折算人民币" />
      </section>

      {/* Rankings */}
      <section className="mt-10" aria-labelledby="rankings-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="rankings-heading" className="text-[21px] font-bold tracking-[-0.015em]">实时排行榜</h2>
            <p className="mt-1 text-[13.5px] text-muted">基于当前索引实时计算，每次打开页面都会更新。</p>
          </div>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Updated {report.generatedAt.slice(0, 16).replace("T", " ")} UTC</span>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <RankingCard
            title="奖金榜"
            subtitle="活跃赛事中现金奖金最高（折合人民币）"
            accent="#a85a00"
            items={rankings.topPrize.slice(0, 10)}
            metricLabel="奖金"
            renderMetric={(e) => (e.prize_cny ? `¥${formatCny(e.prize_cny)}` : "—")}
          />
          <RankingCard
            title="截止榜"
            subtitle="仍可报名、最近截止的赛事"
            accent="#f2512e"
            items={rankings.closingSoon.slice(0, 10)}
            metricLabel="剩余"
            renderMetric={(e) => (e.days_left === null ? "—" : e.days_left === 0 ? "今天" : `${e.days_left} 天`)}
          />
          <RankingCard
            title="多源印证榜"
            subtitle="被多个独立来源同时收录，信息更可信"
            accent="#1d4fd7"
            items={rankings.mostSources.slice(0, 10)}
            metricLabel="来源数"
            renderMetric={(e) => `${e.source_count} 源`}
          />
        </div>
      </section>

      {/* Category distribution + cities + sources */}
      <section className="mt-10 grid gap-4 lg:grid-cols-[1.35fr_1fr]" aria-labelledby="category-heading">
        <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="category-heading" className="text-[17px] font-bold tracking-[-0.01em]">热门赛道分布</h2>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Live events · {live}</span>
          </div>
          <p className="mt-1 text-[12.5px] text-muted">当前 {live} 场可报名活跃赛事中，各赛道覆盖的赛事数（单场可属多个赛道）。</p>
          <CategoryBars categories={stats.byCategory} live={live} />
          <p className="mt-3 text-[12px] text-faint">条形长度为单一色相表示的赛事数；数值同时以文字标注，右侧附占比。</p>
        </div>

        <div className="flex flex-col gap-4">
          <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
            <h2 className="text-[17px] font-bold tracking-[-0.01em]">热门城市 Top 10</h2>
            <p className="mt-1 text-[12.5px] text-muted">线下与混合赛事集中的城市（线上赛事不计入）。</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {rankings.topCities.length === 0 ? (
                <span className="text-[13px] text-muted">暂无线下城市数据。</span>
              ) : (
                rankings.topCities.map((c, i) => (
                  <Link
                    key={c.city}
                    href={`/?city=${encodeURIComponent(c.city)}&sort=deadline`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper/60 px-2.5 py-1 text-[12.5px] font-medium text-ink hover:border-ink hover:text-accent"
                  >
                    <span className="font-mono text-[10.5px] text-faint">{i + 1}</span>
                    {c.label}
                    <span className="font-mono text-[11px] text-muted">{c.count}</span>
                  </Link>
                ))
              )}
            </div>
          </div>

          <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
            <h2 className="text-[17px] font-bold tracking-[-0.01em]">热门国家与地区</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {stats.byCountry.length === 0 ? (
                <span className="text-[13px] text-muted">暂无数据。</span>
              ) : (
                stats.byCountry.map((c) => (
                  <Link
                    key={c.key}
                    href={`/?country=${encodeURIComponent(c.key)}&sort=deadline`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper/60 px-2.5 py-1 text-[12.5px] font-medium text-ink hover:border-ink hover:text-accent"
                  >
                    {c.label}
                    <span className="font-mono text-[11px] text-muted">{c.count}</span>
                  </Link>
                ))
              )}
            </div>
            <h3 className="mt-5 text-[13px] font-bold text-ink">活跃赛事覆盖</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              {stats.countriesCount} 个国家与地区 · {stats.citiesCount} 个城市 · {stats.sourcesCount} 个数据源提供记录
            </p>
          </div>
        </div>
      </section>

      {/* Sources contribution + fee split */}
      <section className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-[17px] font-bold tracking-[-0.01em]">数据源覆盖</h2>
          <p className="mt-1 text-[12.5px] text-muted">每个来源为当前活跃赛事提供的记录数，以及其中参与多源交叉印证的数量。</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[300px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="py-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-faint">来源</th>
                  <th scope="col" className="py-1.5 text-right font-mono text-[11px] uppercase tracking-[0.1em] text-faint">记录</th>
                  <th scope="col" className="py-1.5 text-right font-mono text-[11px] uppercase tracking-[0.1em] text-faint">多源印证</th>
                </tr>
              </thead>
              <tbody>
                {stats.bySource.map((s) => (
                  <tr key={s.source_id} className="border-b border-line/70 last:border-0">
                    <td className="py-1.5 pr-2 text-ink">{s.name}</td>
                    <td className="py-1.5 text-right font-mono tabular text-muted">{s.records}</td>
                    <td className="py-1.5 text-right font-mono tabular text-muted">{s.cross_checked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="rounded-card border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-[17px] font-bold tracking-[-0.01em]">报名费与截止窗口</h2>
          <p className="mt-1 text-[12.5px] text-muted">报名费以来源页面明确写明的金额为准；「未注明」不代表免费。</p>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            <FeeCell label="免费" value={stats.byFee.free} total={live} />
            <FeeCell label="收费" value={stats.byFee.paid} total={live} />
            <FeeCell label="未注明" value={stats.byFee.unknown} total={live} />
          </dl>
          <dl className="mt-4 grid grid-cols-4 gap-2 border-t border-line/70 pt-3">
            <MiniStat label="7 天内截止" value={stats.deadline.within7} />
            <MiniStat label="14 天内" value={stats.deadline.within14} />
            <MiniStat label="30 天内" value={stats.deadline.within30} />
            <MiniStat label="截止待定" value={stats.deadline.noDeadline} />
          </dl>
          <p className="mt-3 text-[12px] text-faint">14 天与 30 天为累计口径；已结束赛事 {stats.endedCount} 场、报名已截止 {stats.closedCount} 场。</p>
        </div>
      </section>

      {/* Monthly report */}
      <section className="mt-10 rounded-card border border-line bg-surface p-5 sm:p-7" aria-labelledby="report-heading">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Monthly report</div>
            <h2 id="report-heading" className="mt-1 text-[22px] font-bold tracking-[-0.02em]">
              {report.periodKey} 月度数据报告
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              由 <code className="rounded bg-ink-soft px-1 font-mono text-[12px]">npm run digest</code> 生成并归档至数据快照表；
              {report.kind === "monthly" && report.createdAt !== report.generatedAt ? (
                <> 归档于 {formatDateZh(report.createdAt.slice(0, 10))}</>
              ) : (
                <> 生成于 {formatDateZh(report.generatedAt.slice(0, 10))}（尚未归档，当前为实时计算）</>
              )}
              。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/reports/${report.periodKey}`} className="rounded-xl bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-accent">单独打开本期</Link>
            <a href={`/api/reports/${report.periodKey}`} className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">本期 JSON</a>
          </div>
        </div>
        <ReportMarkdown markdown={report.markdown} className="mt-2" />
      </section>

      {/* Archive */}
      <section className="mt-10 pb-14" aria-labelledby="archive-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="archive-heading" className="text-[18px] font-bold tracking-[-0.015em]">往期报告归档</h2>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{archive.length} 个快照</span>
        </div>
        {archive.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-line-strong bg-surface/60 px-4 py-6 text-center text-[13.5px] text-muted">
            尚无归档快照。运行 <code className="rounded bg-ink-soft px-1 font-mono text-[12px]">npm run digest</code> 生成月度快照。
          </p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {archive.map((r) => (
              <li key={r.periodKey}>
                <Link
                  href={`/reports/${r.periodKey}`}
                  className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 transition-colors hover:border-ink"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[14px] font-bold text-ink">{r.periodKey}</div>
                    <div className="mt-0.5 truncate text-[12px] text-muted">
                      {r.totalActive} 场活跃 · {r.liveNow} 场可报名{r.avgQuality !== null ? ` · 质量 ${r.avgQuality}` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 text-[12px] font-medium text-faint">查看 →</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-[12px] leading-relaxed text-faint">
          口径说明：所有状态按当前时间实时推导；奖金按固定参考汇率折算人民币，非现金奖励不计入；分布类统计（赛道 / 形式 / 国家 / 报名费 / 截止窗口）只计当前可报名的活跃赛事。
          数据以官方页面为准。
        </p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Presentational pieces
// ---------------------------------------------------------------------------

function Kpi({ value, label, hint, accent = false }: { value: string; label: string; hint?: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-4 py-4">
      <div className={`text-[26px] font-bold leading-none tracking-[-0.02em] tabular sm:text-[28px] ${accent ? "text-accent" : "text-ink"}`}>{value}</div>
      <div className="mt-1.5 text-[12.5px] font-medium text-ink/85">{label}</div>
      {hint ? <div className="mt-0.5 text-[11.5px] text-faint">{hint}</div> : null}
    </div>
  );
}

function RankingCard({
  title,
  subtitle,
  accent,
  items,
  metricLabel,
  renderMetric,
}: {
  title: string;
  subtitle: string;
  accent: string;
  items: RankingEventItem[];
  metricLabel: string;
  renderMetric: (e: RankingEventItem) => string;
}) {
  return (
    <div className="flex h-full flex-col rounded-card border border-line bg-surface">
      <div className="flex items-start gap-2 border-b border-line px-4 pb-3 pt-4">
        <span aria-hidden className="mt-1 h-3 w-1 shrink-0 rounded-full" style={{ background: accent }} />
        <div className="min-w-0">
          <h3 className="text-[16px] font-bold tracking-[-0.01em] text-ink">{title}</h3>
          <p className="mt-0.5 text-[12px] leading-snug text-muted">{subtitle}</p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-6 text-[13px] text-muted">暂无符合条件的赛事。</p>
      ) : (
        <ol className="flex-1 divide-y divide-line/70">
          {items.map((e, i) => (
            <li key={e.id} className="px-4 py-2.5">
              <Link href={`/events/${e.slug}`} className="group flex items-start gap-2.5">
                <span className="mt-0.5 w-4 shrink-0 font-mono text-[11.5px] font-semibold tabular text-faint">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold leading-snug text-ink group-hover:text-accent">
                    <span className="line-clamp-2">{e.title}</span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-faint">
                    <span>{statusLabel(e.status)}</span>
                    {e.start_date ? <span>{formatDateZh(e.start_date)}</span> : null}
                    {e.mode !== "unknown" ? <span>{modeLabel(e.mode)}</span> : null}
                    {e.city ? <span>{e.city}</span> : null}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-[12.5px] font-bold tabular text-ink">{renderMetric(e)}</span>
                  <span className="mt-0.5 block text-[10.5px] text-faint">{metricLabel}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Ranked horizontal bar chart — ONE hue (#257de0) for all bars, value at the bar tip,
 *  plain-text labels + values (nothing color-only), fits 390px. */
function CategoryBars({ categories, live }: { categories: ReportStats["byCategory"]; live: number }) {
  if (categories.length === 0) {
    return <p className="mt-4 text-[13px] text-muted">当前可报名赛事暂无赛道分类数据。</p>;
  }
  const max = Math.max(...categories.map((c) => c.count), 1);
  return (
    <div className="mt-4">
      <div className="space-y-3">
        {categories.map((c) => {
          const w = Math.max(2, (c.count / max) * 100);
          const label = categoryLabel(c.key).zh;
          return (
            <div key={c.key}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <Link href={`/?category=${encodeURIComponent(c.key)}&sort=deadline`} className="min-w-0 truncate text-[13px] font-medium text-ink hover:text-accent">
                  {label}
                </Link>
                <span className="shrink-0 font-mono text-[11.5px] tabular text-muted">
                  <span className="font-semibold text-ink">{c.count}</span> 场 · {Math.round(c.share * 1000) / 10}%
                </span>
              </div>
              <div className="relative h-2 w-full rounded-full bg-ink-soft" aria-hidden>
                <div className="h-full rounded-full" style={{ width: `${w}%`, background: BAR_COLOR }} />
              </div>
            </div>
          );
        })}
      </div>
      {/* Table alternative — same values as text for screen readers / copy-paste. */}
      <details className="mt-4 rounded-lg border border-line bg-paper/50 px-3 py-2">
        <summary className="cursor-pointer text-[12px] font-medium text-muted hover:text-ink">以表格查看赛道数据</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[260px] text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="py-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint">赛道</th>
                <th scope="col" className="py-1.5 text-right font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint">赛事数</th>
                <th scope="col" className="py-1.5 text-right font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint">占比</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.key} className="border-b border-line/70 last:border-0">
                  <td className="py-1.5 text-ink">{categoryLabel(c.key).zh}</td>
                  <td className="py-1.5 text-right font-mono tabular text-muted">{c.count}</td>
                  <td className="py-1.5 text-right font-mono tabular text-muted">{((c.count / Math.max(live, 1)) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function FeeCell({ label, value, total }: { label: string; value: number; total: number }) {
  const pctVal = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="rounded-lg bg-paper/60 px-3 py-2.5">
      <div className="font-mono text-[18px] font-bold leading-none tabular text-ink">{value}</div>
      <div className="mt-1 text-[12px] font-medium text-muted">{label}</div>
      <div className="mt-0.5 font-mono text-[11px] text-faint">{pctVal}%</div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="font-mono text-[17px] font-bold leading-none tabular text-ink">{value}</div>
      <div className="mt-1 text-[11.5px] text-muted">{label}</div>
    </div>
  );
}

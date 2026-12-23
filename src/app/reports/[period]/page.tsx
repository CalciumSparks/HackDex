import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { formatDateZh } from "@/lib/format";
import { getReport, isValidPeriod, listReports } from "@/lib/reports";
import { ReportMarkdown } from "@/components/ReportMarkdown";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ period: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { period } = await params;
  if (!isValidPeriod(period)) return { title: "报告不存在" };
  return {
    title: `${period} 月度数据报告`,
    description: `HackDex ${period} 月度黑客松数据报告：活跃赛事数量、赛道与形式分布、国家地区、报名费与截止窗口、数据源覆盖与奖金统计。`,
    alternates: { canonical: `/reports/${period}` },
  };
}

export default async function ReportPeriodPage({ params }: Props) {
  const { period } = await params;
  if (!isValidPeriod(period)) notFound();
  const db = getDb();
  const report = getReport(db, period);
  if (!report) notFound();

  const s = report.stats;
  const archive = listReports(db).filter((r) => r.periodKey !== period);
  const live = s.liveNow;

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-6">
        <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
          <Link href="/" className="hover:text-ink">发现</Link>
          <span aria-hidden>/</span>
          <Link href="/reports" className="hover:text-ink">数据报告</Link>
          <span aria-hidden>/</span>
          <span className="text-muted">{period}</span>
        </nav>
        <div className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Monthly report · snapshot</div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.02em] sm:text-[36px]">{period} 月度数据报告</h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
          本页为 {period} 周期生成的月度快照。归档时间 {formatDateZh(report.createdAt.slice(0, 10))}
          {report.generatedAt ? `，数据生成于 ${report.generatedAt.slice(0, 16).replace("T", " ")} UTC` : ""}。
          排行榜为实时计算，快照统计数据不随后续索引变化而改写。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/reports" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">返回最新报告与排行榜</Link>
          <a href={`/api/reports/${period}`} className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">本期 JSON</a>
        </div>
      </header>

      {/* Stats cards */}
      <section aria-label="本期核心指标" className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        <StatCard value={String(s.totalActive)} label="活跃赛事" />
        <StatCard value={String(s.liveNow)} label="可报名 / 进行中" accent />
        <StatCard value={String(s.startingInMonth)} label="本月开始" />
        <StatCard value={String(s.createdInMonth)} label="本月新增收录" />
        <StatCard value={s.avgQuality !== null ? String(s.avgQuality) : "—"} label="平均质量分" />
        <StatCard value={`${Math.round(s.multiSourceShare * 1000) / 10}%`} label="多源印证占比" />
      </section>

      <section className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SummaryCard
          title="赛道 Top 5"
          rows={s.byCategory.slice(0, 5).map((c) => ({ label: c.label, value: `${c.count} 场`, pct: live > 0 ? (c.count / live) * 100 : 0 }))}
        />
        <SummaryCard
          title="形式分布"
          rows={s.byMode.map((m) => ({ label: m.label, value: `${m.count} 场`, pct: live > 0 ? (m.count / live) * 100 : 0 }))}
        />
        <SummaryCard
          title="报名费"
          rows={[
            { label: "免费", value: `${s.byFee.free} 场`, pct: live > 0 ? (s.byFee.free / live) * 100 : 0 },
            { label: "收费", value: `${s.byFee.paid} 场`, pct: live > 0 ? (s.byFee.paid / live) * 100 : 0 },
            { label: "未注明", value: `${s.byFee.unknown} 场`, pct: live > 0 ? (s.byFee.unknown / live) * 100 : 0 },
          ]}
        />
      </section>

      <section className="mt-8 rounded-card border border-line bg-surface p-5 sm:p-7" aria-label="报告正文">
        <ReportMarkdown markdown={report.markdown} className="mt-0" />
      </section>

      {archive.length > 0 ? (
        <section className="mt-10 pb-14" aria-labelledby="other-periods">
          <h2 id="other-periods" className="text-[16px] font-bold tracking-[-0.01em]">其它归档周期</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {archive.map((r) => (
              <Link
                key={r.periodKey}
                href={`/reports/${r.periodKey}`}
                className="rounded-xl border border-line bg-surface px-3.5 py-1.5 font-mono text-[12.5px] font-semibold text-ink hover:border-ink hover:text-accent"
              >
                {r.periodKey}
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <div className="h-14" />
      )}
    </div>
  );
}

function StatCard({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-4 py-4">
      <div className={`font-mono text-[24px] font-bold leading-none tracking-[-0.02em] tabular sm:text-[26px] ${accent ? "text-accent" : "text-ink"}`}>{value}</div>
      <div className="mt-1.5 text-[12.5px] font-medium text-ink/85">{label}</div>
    </div>
  );
}

function SummaryCard({ title, rows }: { title: string; rows: { label: string; value: string; pct: number }[] }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <h2 className="text-[14px] font-bold text-ink">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-muted">暂无数据。</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="truncate text-ink/85">{r.label}</span>
                <span className="shrink-0 font-mono tabular text-muted">
                  {r.value} · {Math.round(r.pct)}%
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-ink-soft" aria-hidden>
                <div className="h-full rounded-full" style={{ width: `${Math.max(1, Math.min(100, r.pct))}%`, background: "#257de0" }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import Link from "next/link";
import type { IndexStats } from "@/lib/search";
import { formatBeijing } from "@/lib/format";

function Stat({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={`text-[26px] font-bold leading-none tracking-[-0.02em] sm:text-[30px] ${accent ? "text-accent" : "text-ink"}`}>{value}</span>
      <span className="mt-1.5 text-[12.5px] text-muted">{label}</span>
    </div>
  );
}

export function HomeHero({ stats }: { stats: IndexStats }) {
  const live = stats.live.toLocaleString("en-US");
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div className="pointer-events-none absolute inset-0 grid-dots opacity-[0.55]" aria-hidden />
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full opacity-70 blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(242,81,46,0.22), rgba(242,81,46,0) 68%)" }}
        aria-hidden
      />
      <div className="relative mx-auto w-full max-w-[1320px] px-4 pb-9 pt-10 sm:px-6 sm:pb-11 sm:pt-14">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1 font-mono text-[11.5px] font-medium text-muted backdrop-blur">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green" />
            </span>
            多源聚合 · 自动去重 · 字段级溯源
          </div>
          <h1 className="mt-4 text-[28px] font-bold leading-[1.18] tracking-[-0.03em] sm:text-[44px]">
            <span className="block">一个搜索框，</span>
            <span className="block">
              找到全网<span className="relative inline-block text-accent">正在报名<svg className="absolute -bottom-1 left-0 h-[8px] w-full text-accent/35" viewBox="0 0 200 8" preserveAspectRatio="none" aria-hidden><path d="M2 6c30-4 70-5 110-3s55 2 86-1" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></span>的黑客松
            </span>
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted sm:text-[16px]">
            把散落在 Devpost、MLH、Devfolio、Unstop、DoraHacks、HackerTrip 等 {stats.sources} 个来源的赛事抓到一起，同一场只保留一条，并告诉你每个字段来自哪里、何时核验。
          </p>
        </div>

        <div className="mt-7 grid max-w-3xl grid-cols-2 gap-x-6 gap-y-5 border-t border-line/80 pt-6 sm:grid-cols-4">
          <Stat value={live} label="可报名 / 进行中的赛事" accent />
          <Stat value={String(stats.closing7)} label="7 天内截止" />
          <Stat value={String(stats.sources)} label="持续采集的数据源" />
          <Stat value={String(stats.zh)} label="中文优先收录的赛事" />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-faint">
          {stats.lastIngestAt ? <span>最近采集 {formatBeijing(stats.lastIngestAt, true)}（北京时间）</span> : null}
          <span>·</span>
          <span>{stats.total.toLocaleString("en-US")} 条规范化记录</span>
          <span>·</span>
          <span>{stats.cities} 个城市 / {stats.countries} 个国家与地区</span>
        </div>
      </div>
    </section>
  );
}

/** Landing-only shortcut row under the search bar. */
export function QuickLinks({ stats }: { stats: IndexStats }) {
  const links = [
    { href: "/?closing=7&sort=deadline", label: "7 天内截止", hint: `${stats.closing7}` },
    { href: "/?mode=online&sort=deadline", label: "线上可参加", hint: "" },
    { href: "/?category=ai&sort=relevance", label: "AI / 智能体赛道", hint: "" },
    { href: "/?prize=50000", label: "奖金 ≥ ¥5 万", hint: "" },
    { href: "/calendar", label: "按月看日历", hint: "" },
    { href: "/map", label: "线下赛事地图", hint: "" },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition-all hover:-translate-y-px hover:border-ink"
        >
          {l.label}
          {l.hint ? <span className="rounded-md bg-accent-soft px-1.5 font-mono text-[11px] font-semibold text-accent">{l.hint}</span> : null}
        </Link>
      ))}
    </div>
  );
}

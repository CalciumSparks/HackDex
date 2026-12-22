import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { DEFAULT_QUERY, getIndexStats, searchEvents } from "@/lib/search";
import { CATEGORIES, type Mode } from "@/lib/taxonomy";
import { formatCny, modeLabel } from "@/lib/format";
import { topicHref, topicInfo, siteBase } from "@/lib/landing";
import { LandingJsonLd, LandingShell, LinkChips, StatChip } from "@/components/LandingShell";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SP>;
}

function pageParam(sp: SP): number {
  const raw = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const info = topicInfo(slug);
  if (!info) return { title: "专题不存在" };
  const r = searchEvents(getDb(), { ...DEFAULT_QUERY, categories: [slug], scope: "live", sort: "deadline", pageSize: 24 });
  const title = `${info.zh}黑客松 · 正在报名的 ${r.total} 场活动`;
  const desc = `${info.zh}方向目前有 ${r.total} 场正在报名或即将开始的黑客松与赛事。${info.intro}`.slice(0, 155);
  return {
    title,
    description: desc,
    alternates: { canonical: topicHref(slug) },
    openGraph: { title: `${title} · HackDex`, description: desc },
  };
}

export default async function TopicLandingPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const info = topicInfo(slug);
  if (!info) notFound();

  const db = getDb();
  const page = pageParam(sp);
  const modeRaw = Array.isArray(sp.mode) ? sp.mode[0] : sp.mode;
  const modeFilter = modeRaw === "online" || modeRaw === "offline" || modeRaw === "hybrid" ? (modeRaw as Mode) : null;
  const r = searchEvents(db, { ...DEFAULT_QUERY, categories: [slug], modes: modeFilter ? [modeFilter] : [], scope: "live", sort: "deadline", page, pageSize: 24 });
  const stats = getIndexStats(db);

  const online = r.facets.modes.find((m) => m.key === "online")?.count ?? 0;
  const offline = r.facets.modes.find((m) => m.key === "offline")?.count ?? 0;
  const hybrid = r.facets.modes.find((m) => m.key === "hybrid")?.count ?? 0;
  const withPrize = r.items.filter((e) => (e.prize_cny ?? 0) > 0);
  const maxPrize = Math.max(0, ...withPrize.map((e) => e.prize_cny ?? 0));
  const freeCount = r.items.filter((e) => e.cost === "free").length;
  const first = r.items[0];
  const topCities = r.facets.cities.slice(0, 8);
  const related = CATEGORIES.filter((c) => c.slug !== slug)
    .map((c) => ({ slug: c.slug, zh: c.zh, count: stats.categories.find((b) => b.key === c.slug)?.count ?? 0 }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const intro = (
    <>
      {info.intro} 当前正在报名或即将开始的共 <b className="font-semibold text-ink">{r.total}</b> 场：线上 {online} 场、线下 {offline} 场、线上+线下 {hybrid} 场
      {withPrize.length > 0 ? <>，其中 {withPrize.length} 场设有可换算的现金奖金{maxPrize > 0 ? <>（最高约 ¥{formatCny(maxPrize)}）</> : null}</> : null}
      {freeCount > 0 ? <>，{freeCount} 场明确免报名费</> : null}。
      {first ? <> 最近截止的一场是「{first.title}」，现在就可以报名。</> : null}
    </>
  );

  const basePath = topicHref(slug);
  const crumbs = [{ href: basePath, label: `${info.zh}黑客松` }];

  return (
    <>
      <LandingShell
        kicker="Topic · 赛道专题"
        title={
          <>
            <span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: info.color }} aria-hidden />
            {info.zh}黑客松
            <div className="mt-1 text-[16px] font-medium text-muted sm:text-[18px]">正在报名的 {r.total} 场活动 · {info.en}</div>
          </>
        }
        count={r.total}
        intro={intro}
        crumbs={crumbs}
        events={r.items}
        sp={{ page: page > 1 ? String(page) : undefined, mode: modeFilter ?? undefined }}
        basePath={basePath}
        page={r.page}
        pages={r.pages}
        afterGrid={
          <>
            {topCities.length > 0 ? <LinkChips title="按城市浏览该方向" links={topCities.map((c) => ({ href: `/?city=${encodeURIComponent(c.key)}&category=${slug}&sort=deadline`, label: c.label, hint: String(c.count) }))} /> : null}
            <LinkChips title="相关赛道专题" links={related.map((c) => ({ href: topicHref(c.slug), label: c.zh, hint: String(c.count) }))} />
            <section className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink px-5 py-4 text-white">
              <div>
                <div className="text-[15px] font-bold">订阅「{info.zh}」新赛事</div>
                <div className="mt-0.5 text-[12.5px] text-white/65">RSS / ICS 日历，有新赛事或临近截止时自动提醒。</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={`/api/feeds/rss?category=${slug}`} className="rounded-xl bg-white px-3.5 py-1.5 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">RSS</a>
                <a href={`/api/feeds/ics?category=${slug}`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">ICS 日历</a>
                <Link href={`/?category=${slug}&sort=deadline`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">在搜索页打开</Link>
              </div>
            </section>
          </>
        }
      >
        <StatChip label="线上" value={online} />
        <StatChip label="线下" value={offline} />
        <StatChip label="混合" value={hybrid} />
        {maxPrize > 0 ? <StatChip label="最高奖金" value={`¥${formatCny(maxPrize)}`} /> : null}
        {(["online", "offline", "hybrid"] as Mode[]).map((m) => {
          const on = modeFilter === m;
          return (
            <Link
              key={m}
              href={on ? `/topics/${slug}` : `/topics/${slug}?mode=${m}`}
              className={`rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"}`}
            >
              {modeLabel(m)}活动
            </Link>
          );
        })}
      </LandingShell>
      <LandingJsonLd baseUrl={`${siteBase()}${basePath}`} name={`${info.zh}黑客松`} description={`${info.zh}方向正在报名的黑客松与赛事（${r.total} 场）`} items={r.items} crumbs={crumbs} />
    </>
  );
}

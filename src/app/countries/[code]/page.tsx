import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { DEFAULT_QUERY, getIndexStats, searchEvents } from "@/lib/search";
import { categoryLabel } from "@/lib/taxonomy";
import { formatCny, modeLabel } from "@/lib/format";
import { CONTINENT_LABELS } from "@/lib/geo";
import { cityHref, countryHref, resolveCountryParam, siteBase, topicHref, TOPIC_INTROS } from "@/lib/landing";
import { LandingJsonLd, LandingShell, LinkChips, StatChip } from "@/components/LandingShell";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
interface Props {
  params: Promise<{ code: string }>;
  searchParams: Promise<SP>;
}

function pageParam(sp: SP): number {
  const raw = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const country = resolveCountryParam(code);
  if (!country) return { title: "国家或地区不存在" };
  const r = searchEvents(getDb(), { ...DEFAULT_QUERY, countries: [country.code], scope: "live", sort: "deadline", pageSize: 24 });
  const title = `${country.zh}黑客松 · 正在报名的 ${r.total} 场活动`;
  const desc = `${country.zh}（${country.en}）目前有 ${r.total} 场正在报名或即将开始的黑客松与 AI 赛事，按城市与赛道筛选，来源可溯。`;
  return {
    title,
    description: desc,
    alternates: { canonical: countryHref(country.code) },
    openGraph: { title: `${title} · HackDex`, description: desc },
  };
}

export default async function CountryLandingPage({ params, searchParams }: Props) {
  const { code } = await params;
  const sp = await searchParams;
  const country = resolveCountryParam(code);
  if (!country) notFound();

  const db = getDb();
  const page = pageParam(sp);
  const r = searchEvents(db, { ...DEFAULT_QUERY, countries: [country.code], scope: "live", sort: "deadline", page, pageSize: 24 });
  if (r.total === 0 && page === 1) {
    // Unknown-to-our-index countries still render only when the geo table knows them (keeps long-tail pages).
    if (!country) notFound();
  }
  const stats = getIndexStats(db);

  const online = r.facets.modes.find((m) => m.key === "online")?.count ?? 0;
  const offline = r.facets.modes.find((m) => m.key === "offline")?.count ?? 0;
  const hybrid = r.facets.modes.find((m) => m.key === "hybrid")?.count ?? 0;
  const maxPrize = Math.max(0, ...r.items.map((e) => e.prize_cny ?? 0));
  const topCities = r.facets.cities.slice(0, 12);
  const topCats = r.facets.categories.filter((c) => c.count > 0).slice(0, 8);
  const first = r.items[0];

  const intro = (
    <>
      {country.zh}（{country.en}，{CONTINENT_LABELS[country.continent].zh}）目前共有 <b className="font-semibold text-ink">{r.total}</b> 场正在报名或即将开始的黑客松与 AI 赛事
      {r.total > 0 ? (
        <>
          ：线上 {online} 场、线下 {offline} 场、线上+线下 {hybrid} 场
          {topCities[0] ? <>，赛事最集中的城市是{topCities[0].label}（{topCities[0].count} 场）</> : null}
          {maxPrize > 0 ? <>，最高奖金约 ¥{formatCny(maxPrize)}</> : null}
          {first ? <>。最近截止的一场是「{first.title}」</> : null}
          。
        </>
      ) : (
        "。"
      )}
    </>
  );

  const basePath = countryHref(country.code);
  const crumbs = [{ href: basePath, label: `${country.zh}黑客松` }];
  const otherCountries = stats.topCountries.filter((c) => c.key !== country.code).slice(0, 10);
  void cityHref;

  return (
    <>
      <LandingShell
        kicker="Country · 国家与地区专题"
        title={
          <>
            {country.zh}黑客松
            <span className="ml-2 text-[18px] font-semibold text-muted sm:text-[22px]">{country.en}</span>
            <div className="mt-1 text-[16px] font-medium text-muted sm:text-[18px]">正在报名的 {r.total} 场活动</div>
          </>
        }
        count={r.total}
        intro={intro}
        crumbs={crumbs}
        events={r.items}
        sp={{ page: page > 1 ? String(page) : undefined }}
        basePath={basePath}
        page={r.page}
        pages={r.pages}
        afterGrid={
          <>
            <LinkChips title="按城市浏览" links={topCities.map((c) => ({ href: cityHref(c.label), label: c.label, hint: String(c.count) }))} />
            <LinkChips title="热门赛道" links={topCats.map((c) => ({ href: `/?country=${country.code}&category=${c.key}&sort=deadline`, label: categoryLabel(c.key).zh, hint: String(c.count) }))} />
            <LinkChips title="其它国家与地区" links={otherCountries.map((c) => ({ href: countryHref(c.key), label: c.label, hint: String(c.count) }))} />
            <LinkChips title="方向专题" links={Object.keys(TOPIC_INTROS).slice(0, 8).map((slug) => ({ href: topicHref(slug), label: categoryLabel(slug).zh }))} />
            <section className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink px-5 py-4 text-white">
              <div>
                <div className="text-[15px] font-bold">订阅 {country.zh} 的新赛事</div>
                <div className="mt-0.5 text-[12.5px] text-white/65">RSS / ICS 日历，有新赛事或临近截止时自动提醒。</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={`/api/feeds/rss?country=${country.code}`} className="rounded-xl bg-white px-3.5 py-1.5 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">RSS</a>
                <a href={`/api/feeds/ics?country=${country.code}`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">ICS 日历</a>
                <Link href={`/?country=${country.code}&sort=deadline`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">在搜索页打开</Link>
              </div>
            </section>
          </>
        }
      >
        <StatChip label="线下" value={offline} />
        <StatChip label="线上" value={online} />
        <StatChip label="混合" value={hybrid} />
        <StatChip label="大洲" value={CONTINENT_LABELS[country.continent].zh} />
        {(["offline", "online", "hybrid"] as const).map((m) => (
          <Link key={m} href={`/?country=${country.code}&mode=${m}&sort=deadline`} className="text-[12.5px] font-medium text-muted underline decoration-line-strong hover:text-accent">
            {modeLabel(m)}活动
          </Link>
        ))}
      </LandingShell>
      <LandingJsonLd baseUrl={`${siteBase()}${basePath}`} name={`${country.zh}黑客松`} description={`${country.zh}正在报名的黑客松与 AI 赛事（${r.total} 场）`} items={r.items} crumbs={crumbs} />
    </>
  );
}

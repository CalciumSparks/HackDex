import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { DEFAULT_QUERY, getIndexStats, searchEvents } from "@/lib/search";
import { categoryLabel } from "@/lib/taxonomy";
import { formatDateZh, formatCny } from "@/lib/format";
import { CITIES, countryByCode } from "@/lib/geo";
import { cityCountryLabel, cityHref, resolveCityParam, siteBase, topicHref, TOPIC_INTROS } from "@/lib/landing";
import { LandingJsonLd, LandingShell, LinkChips, StatChip } from "@/components/LandingShell";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
interface Props {
  params: Promise<{ city: string }>;
  searchParams: Promise<SP>;
}

function pageParam(sp: SP): number {
  const raw = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 1 ? n : 1;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city } = await params;
  const info = resolveCityParam(city);
  const db = getDb();
  const r = searchEvents(db, { ...DEFAULT_QUERY, cities: [info.zh], scope: "live", sort: "deadline", pageSize: 24 });
  const title = `${info.zh}黑客松 · 正在报名的 ${r.total} 场活动`;
  const desc = `${info.zh}（${info.en}）目前有 ${r.total} 场正在报名或即将开始的黑客松与 AI 赛事，聚合 Devpost、MLH、Devfolio、Unstop、DoraHacks 等来源，自动去重并标注来源。`;
  return {
    title,
    description: desc,
    alternates: { canonical: `/cities/${encodeURIComponent(info.zh)}` },
    openGraph: { title: `${title} · HackDex`, description: desc },
  };
}

export default async function CityLandingPage({ params, searchParams }: Props) {
  const { city } = await params;
  const sp = await searchParams;
  const info = resolveCityParam(city);
  if (!info.found) notFound();

  const db = getDb();
  const page = pageParam(sp);
  const query = { ...DEFAULT_QUERY, cities: [info.zh], scope: "live" as const, sort: "deadline" as const, page, pageSize: 24 };
  const r = searchEvents(db, query);
  const stats = getIndexStats(db);
  if (r.total === 0 && !CITIES.some((c) => c.zh === info.zh)) notFound();

  const countryInfo = countryByCode(CITIES.find((c) => c.zh === info.zh)?.country ?? "");
  const offlineCount = r.facets.modes.find((m) => m.key === "offline")?.count ?? 0;
  const onlineCount = r.facets.modes.find((m) => m.key === "online")?.count ?? 0;
  const hybridCount = r.facets.modes.find((m) => m.key === "hybrid")?.count ?? 0;
  const upcoming = r.items[0];
  const nextDeadline = upcoming?.reg_deadline ? formatDateZh(upcoming.reg_deadline.slice(0, 10)) : upcoming?.start_date ? formatDateZh(upcoming.start_date) : null;
  const topCats = r.facets.categories.filter((c) => c.count > 0).slice(0, 6);
  const maxPrize = Math.max(0, ...r.items.map((e) => e.prize_cny ?? 0));

  // Other live cities (global top + same-country cities that have events).
  const otherCities = stats.topCities
    .filter((c) => c.key !== info.zh)
    .filter((c) => !countryInfo || countryByCode(CITIES.find((x) => x.zh === c.key)?.country ?? "")?.code === countryInfo.code)
    .slice(0, 10);

  const intro = (
    <>
      {info.zh}
      {info.en && info.en !== info.zh ? <span className="text-faint">（{info.en}）</span> : null}
      {countryInfo ? <span>，{countryInfo.zh}</span> : null}
      。当前共 <b className="font-semibold text-ink">{r.total}</b> 场正在报名或即将开始的黑客松与 AI 赛事
      {r.total > 0 ? (
        <>
          ：线下 {offlineCount} 场、线上 {onlineCount} 场、线上+线下 {hybridCount} 场
          {upcoming ? <>，最近一场是「{upcoming.title}」{nextDeadline ? `（${nextDeadline}）` : ""}</> : null}
          {maxPrize > 0 ? <>，最高奖金约 ¥{formatCny(maxPrize)}</> : null}
          。
        </>
      ) : (
        "。"
      )}{" "}
      本页列出{info.zh}的线下与本地活动；想参加线上活动可以看{" "}
      <Link href={`/?city=${encodeURIComponent(info.zh)}&sort=deadline`} className="font-medium text-accent underline decoration-accent/30 hover:decoration-accent">搜索页的完整筛选</Link>。
    </>
  );

  const basePath = cityHref(info.zh);
  const crumbs = [{ href: basePath, label: `${info.zh}黑客松` }];

  return (
    <>
      <LandingShell
        kicker="City · 城市专题"
        title={
          <>
            {info.zh}黑客松
            {countryInfo ? <span className="ml-2 text-[18px] font-semibold text-muted sm:text-[22px]">{countryInfo.zh} · {info.en}</span> : null}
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
            <LinkChips title="按赛道浏览该城市" links={topCats.map((c) => ({ href: `/?city=${encodeURIComponent(info.zh)}&category=${c.key}&sort=deadline`, label: categoryLabel(c.key).zh, hint: String(c.count) }))} />
            <LinkChips title="同国家的其它城市" links={otherCities.map((c) => ({ href: cityHref(c.key), label: c.key, hint: String(c.count) }))} />
            <LinkChips
              title="热门方向专题"
              links={Object.keys(TOPIC_INTROS).slice(0, 8).map((slug) => ({ href: topicHref(slug), label: categoryLabel(slug).zh }))}
            />
            <section className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink px-5 py-4 text-white">
              <div>
                <div className="text-[15px] font-bold">订阅 {info.zh} 的新赛事</div>
                <div className="mt-0.5 text-[12.5px] text-white/65">把筛选结果保存为 RSS / ICS 日历，有新赛事或临近截止时自动推送。</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={`/api/feeds/rss?city=${encodeURIComponent(info.zh)}`} className="rounded-xl bg-white px-3.5 py-1.5 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">RSS</a>
                <a href={`/api/feeds/ics?city=${encodeURIComponent(info.zh)}`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">ICS 日历</a>
                <Link href={`/?city=${encodeURIComponent(info.zh)}&sort=deadline`} className="rounded-xl border border-white/25 px-3.5 py-1.5 text-[13px] font-semibold hover:border-white">在搜索页打开</Link>
              </div>
            </section>
          </>
        }
      >
        <StatChip label="线下" value={offlineCount} />
        <StatChip label="线上" value={onlineCount} />
        <StatChip label="混合" value={hybridCount} />
        {topCats[0] ? <StatChip label="最热方向" value={categoryLabel(topCats[0].key).zh} /> : null}
      </LandingShell>
      <LandingJsonLd baseUrl={`${siteBase()}${basePath}`} name={`${info.zh}黑客松`} description={`${info.zh}正在报名的黑客松与 AI 赛事（${r.total} 场）`} items={r.items} crumbs={crumbs} />
      {cityCountryLabel(info.zh) ? <span className="sr-only">{cityCountryLabel(info.zh)}</span> : null}
    </>
  );
}

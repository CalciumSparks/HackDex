import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getDb } from "@/lib/db";
import {
  parseSearchParams,
  searchEvents,
  searchAll,
  getIndexStats,
  queryToParams,
  DEFAULT_QUERY,
  type SearchQuery,
  type SearchResult,
} from "@/lib/search";
import { toLightEvent, type LightEvent } from "@/lib/recommend";
import { Recommendations } from "@/components/Recommendations";
import { activeChips, paramFirst, paramList } from "@/lib/url";
import { countryByCode } from "@/lib/geo";
import { EventCard } from "@/components/EventCard";
import { FilterSidebar } from "@/components/FilterSidebar";
import { SearchBar } from "@/components/SearchBar";
import { SortSelect, MobileFiltersToggle, SubscribeButton } from "@/components/SortSelect";
import { ViewTabs } from "@/components/ViewTabs";
import { Pagination, Chips } from "@/components/Pagination";
import { HomeHero, QuickLinks } from "@/components/HomeHero";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const sp = await searchParams;
  const q = parseSearchParams(sp);
  const parts: string[] = [];
  if (q.q) parts.push(`“${q.q}”`);
  if (q.categories.length) parts.push(q.categories.join(" / "));
  if (q.modes.length) parts.push(q.modes.map((m) => (({ online: "线上", offline: "线下", hybrid: "混合", unknown: "未说明" }) as Record<string, string>)[m] ?? m).join(" / "));
  if (q.closingIn) parts.push(`${q.closingIn} 天内截止`);
  if (q.cities.length) parts.push(q.cities.join(" / "));
  if (parts.length === 0) return { title: "HackDex · 黑客松活动聚合搜索" };
  return {
    title: `${parts.join(" · ")} 黑客松赛事`,
    description: `按${parts.join("、")}筛选正在报名中的黑客松与 AI 赛事，聚合 8 个来源、自动去重、标注来源与核验时间。`,
  };
}

export default async function HomePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const query = parseSearchParams(sp);
  const db = getDb();
  const result = searchEvents(db, query);
  const stats = getIndexStats(db);

  const isLanding = !query.q && !hasFilters(query);
  const sources = db.prepare("SELECT id, name FROM sources").all() as { id: string; name: string }[];
  const sourceLabel = Object.fromEntries(sources.map((s) => [s.id, s.name]));
  const countries = Object.fromEntries(
    result.facets.countries.map((b) => {
      const c = countryByCode(b.key);
      return [b.key, c?.zh ?? b.key];
    }),
  );
  // Chips for country selections that may not be in the current facet list.
  for (const code of paramList(sp, "country")) countries[code] = countries[code] ?? (countryByCode(code)?.zh ?? code);

  const chips = activeChips(sp, "/", { sources: sourceLabel, countries });
  const clearAllHref = query.q ? `/?q=${encodeURIComponent(query.q)}` : "/";

  // Only the top 2 results get the featured treatment on the first page of the unfiltered landing view.
  const featuredCount = isLanding && result.page === 1 ? 2 : 0;
  // Lightweight live candidates for the client-side "为你推荐" block (only on the landing view, page 1).
  const recCandidates: LightEvent[] =
    isLanding && result.page === 1
      ? searchAll(db, { ...DEFAULT_QUERY, sort: "relevance" }).slice(0, 150).map(toLightEvent)
      : [];
  // Deadlines sorted ascending: show the exact day count on every card instead of "报名中".
  const granular = query.sort === "deadline" || query.closingIn !== null;

  return (
    <>
      {isLanding ? <HomeHero stats={stats} /> : null}

      <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6">
        {/* Search hero / compact search bar */}
        <section className={isLanding ? "pt-7" : "pt-6"}>
          {!isLanding ? (
            <div className="mb-4 flex flex-col gap-3">
              <div className="max-w-3xl">
                <Suspense fallback={<div className="h-[42px] rounded-2xl border border-line bg-surface" />}>
                  <SearchBar initialQuery={query.q} size="sm" />
                </Suspense>
              </div>
              {query.q ? (
                <p className="text-[13px] text-muted">
                  “<span className="font-semibold text-ink">{query.q}</span>” 找到 <span className="font-mono font-semibold text-ink">{result.total}</span> 个赛事
                  <span className="text-faint"> · {result.tookMs} ms</span>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="max-w-3xl">
              <Suspense fallback={<div className="h-[54px] rounded-2xl border border-line-strong bg-surface" />}>
                <SearchBar initialQuery="" size="lg" />
              </Suspense>
            </div>
          )}
          {isLanding ? (
            <div className="mt-4">
              <QuickLinks stats={stats} />
            </div>
          ) : null}
        </section>

        {/* Main 2-col layout */}
        <div className="mt-6 grid gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
          {/* Desktop sidebar */}
          <div className="hidden lg:block">
            <div className="sticky top-[72px] max-h-[calc(100dvh-88px)] overflow-y-auto pr-1 no-scrollbar">
              <FilterSidebar sp={sp} query={query} facets={result.facets} />
            </div>
          </div>

          <section className="min-w-0">
            {/* Toolbar */}
            <div className="mb-4 flex flex-wrap items-center gap-2.5">
              <div className="mr-auto flex items-center gap-3">
                <h2 className="text-[17px] font-bold tracking-[-0.01em]">
                  {query.q ? "搜索结果" : query.scope === "ended" ? "已结束的赛事" : "正在报名 / 进行中"}
                </h2>
                <span className="rounded-full bg-ink-soft px-2.5 py-0.5 font-mono text-[12px] font-semibold text-ink">
                  {result.total}
                </span>
                {result.scope === "live" && result.liveTotal > result.total ? (
                  <span className="text-[12.5px] text-faint">（已过滤掉不匹配的 {result.liveTotal - result.total} 个）</span>
                ) : null}
              </div>
              <MobileFiltersToggle>
                <FilterSidebar sp={sp} query={query} facets={result.facets} />
              </MobileFiltersToggle>
              {query.scope === "live" ? (
                <Link
                  href={buildScopeHref(sp, "all")}
                  className="inline-flex h-[36px] items-center rounded-xl border border-line bg-surface px-3 text-[13px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  含已结束
                </Link>
              ) : (
                <Link
                  href={buildScopeHref(sp, "live")}
                  className="inline-flex h-[36px] items-center rounded-xl border border-ink bg-ink px-3 text-[13px] font-medium text-white"
                >
                  只看可报名
                </Link>
              )}
              <SortSelect value={query.sort} />
              <div className="hidden sm:block">
                <SubscribeButton sp={sp} />
              </div>
              <ViewTabs sp={sp} active="list" />
            </div>

            {/* Active chips */}
            {chips.length > 0 ? (
              <div className="mb-4 rounded-xl border border-line bg-surface/70 px-3 py-2.5">
                <Chips chips={chips} onClear={clearAllHref} />
              </div>
            ) : null}

            {/* Results */}
            {result.items.length === 0 ? (
              <EmptyState query={query} sp={sp} liveTotal={stats.live} />
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {result.items.map((e, i) => (
                    <EventCard key={e.id} e={e} featured={i < featuredCount} granular={granular} />
                  ))}
                </div>
                {isLanding && result.page === 1 && recCandidates.length > 0 ? <Recommendations candidates={recCandidates} /> : null}
                <Pagination sp={sp} page={result.page} pages={result.pages} />
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-faint">
                  <span>
                    第 {(result.page - 1) * result.pageSize + 1}–{Math.min(result.page * result.pageSize, result.total)} 条，共 {result.total} 条 · 查询 {result.tookMs} ms
                  </span>
                  <span>信息来自各公开来源，最终以主办方官方页面为准</span>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function hasFilters(q: SearchQuery): boolean {
  return (
    q.categories.length > 0 || q.modes.length > 0 || q.statuses.length > 0 || q.continents.length > 0 ||
    q.countries.length > 0 || q.cities.length > 0 || q.eligibility.length > 0 || q.prizeMin !== null ||
    q.closingIn !== null || q.from !== null || q.to !== null || q.freeOnly || q.sources.length > 0 || q.scope !== "live"
  );
}

function buildScopeHref(sp: SP, scope: "live" | "all"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "page" || k === "scope") continue;
    p.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  if (scope !== "live") p.set("scope", scope);
  const qs = p.toString();
  return qs ? `/?${qs}` : "/";
}

function EmptyState({ query, sp, liveTotal }: { query: SearchQuery; sp: SP; liveTotal: number }) {
  const hasFilters = queryToParams(query).toString().length > 0;
  const q = paramFirst(sp, "q");
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink-soft text-ink">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6M8.5 11h5" />
        </svg>
      </div>
      <h3 className="mt-4 text-[17px] font-bold">没有符合条件的赛事</h3>
      <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-muted">
        {q ? (
          <>
            换个关键词试试，例如去掉限定词只搜 <span className="font-medium text-ink">“{q.split(/\s+/)[0]}”</span>；或者放宽筛选条件。
          </>
        ) : (
          "当前筛选组合太窄了。放宽一两个条件，或看看全部可报名的赛事。"
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {hasFilters && q ? (
          <Link href={`/?q=${encodeURIComponent(q)}`} className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">
            保留关键词，清空筛选
          </Link>
        ) : null}
        <Link href="/" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">
          查看全部 {liveTotal} 个可报名赛事
        </Link>
        <Link href="/?scope=all" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">
          包含已结束
        </Link>
      </div>
    </div>
  );
}

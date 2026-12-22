import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { CATEGORIES } from "@/lib/taxonomy";
import { parseSearchParams, searchAll, type SearchQuery } from "@/lib/search";
import { paramFirst, paramList } from "@/lib/url";
import { EventRowMini } from "@/components/EventCard";
import { SearchBar } from "@/components/SearchBar";
import { SortSelect } from "@/components/SortSelect";
import { ViewTabs } from "@/components/ViewTabs";
import { CalendarMonth, CategoryLegend } from "@/components/CalendarView";
import { modeLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "黑客松日历 · 按月查看即将开始的赛事",
  description: "以月历方式浏览所有正在报名和即将开始的黑客松、AI 赛事。支持按赛道、形式筛选，日历与列表实时同步。",
};

type SP = Record<string, string | string[] | undefined>;

const MONTHS_TO_SHOW = 6;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const base: SearchQuery = parseSearchParams({ ...sp, page: "1", size: "60" });
  // Calendar is for upcoming things: always generic live scope, no status filter.
  const query: SearchQuery = { ...base, scope: "live", statuses: [], page: 1, pageSize: 60 };
  const db = getDb();
  const events = searchAll(db, query, new Date());

  // Month cursor: ?m=2027-01 ; default = current month (UTC+8)
  const monthParam = paramFirst(sp, "m");
  const now = new Date();
  const bjNow = new Date(now.getTime() + 8 * 3600_000);
  let startYear = bjNow.getUTCFullYear();
  let startMonth0 = bjNow.getUTCMonth();
  const mm = monthParam.match(/^(\d{4})-(\d{2})$/);
  if (mm) {
    startYear = Number(mm[1]);
    startMonth0 = Math.max(0, Math.min(11, Number(mm[2]) - 1));
  }
  const months: { year: number; month0: number }[] = [];
  for (let i = 0; i < MONTHS_TO_SHOW; i++) {
    const d = new Date(Date.UTC(startYear, startMonth0 + i, 1));
    months.push({ year: d.getUTCFullYear(), month0: d.getUTCMonth() });
  }
  const prev = new Date(Date.UTC(startYear, startMonth0 - 1, 1));
  const next = new Date(Date.UTC(startYear, startMonth0 + MONTHS_TO_SHOW, 1));
  const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const todayYmd = `${bjNow.getUTCFullYear()}-${String(bjNow.getUTCMonth() + 1).padStart(2, "0")}-${String(bjNow.getUTCDate()).padStart(2, "0")}`;

  // Events that start in the displayed window vs. undated events.
  const windowStart = `${months[0].year}-${String(months[0].month0 + 1).padStart(2, "0")}-01`;
  const lastM = months[months.length - 1];
  const windowEnd = `${lastM.year}-${String(lastM.month0 + 2).padStart(2, "0")}-01`;
  const undated = events.filter((e) => !e.start_date);
  const beyond = events.filter((e) => e.start_date && e.start_date >= windowEnd);
  const past = events.filter((e) => e.start_date && e.start_date < todayYmd);

  // Deadline list for the next 30 days
  const closingSoon = events
    .filter((e) => {
      const iso = e.reg_deadline ?? e.start_at;
      if (!iso) return false;
      const d = Math.ceil((Date.parse(iso) - now.getTime()) / 86_400_000);
      return d >= 0 && d <= 30 && e.status !== "ongoing";
    })
    .sort((a, b) => Date.parse(a.reg_deadline ?? a.start_at ?? "") - Date.parse(b.reg_deadline ?? b.start_at ?? ""))
    .slice(0, 8);

  const qsBase = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "m" || k === "page") continue;
    qsBase.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  const keepQs = qsBase.toString();

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-line pb-5 pt-7 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[26px] font-bold tracking-[-0.025em] sm:text-[32px]">赛事日历</h1>
            <ViewTabs sp={sp} active="calendar" />
          </div>
          <p className="mt-2 max-w-2xl text-[14px] text-muted">
            按开始日期排列的 {events.length} 场进行中 / 即将开始的赛事。点任意赛事查看详情与来源；日历上的颜色代表赛道方向。
          </p>
        </div>
        <div className="flex w-full max-w-md flex-col gap-2 md:w-[380px]">
          <Suspense fallback={<div className="h-[42px] rounded-2xl border border-line bg-surface" />}>
            <SearchBar initialQuery={base.q} size="sm" basePath="/calendar" />
          </Suspense>
        </div>
      </header>

      {/* Filter row (one row above the charts, per the dashboard rules) */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 w-full items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:hidden">
          <div className="flex items-center gap-1.5">
            {CATEGORIES.map((c) => {
              const on = base.categories.includes(c.slug);
              const p = new URLSearchParams(keepQs);
              const cur = paramList(sp, "category");
              const nextCats = on ? cur.filter((x) => x !== c.slug) : [...cur, c.slug];
              if (nextCats.length) p.set("category", nextCats.join(",")); else p.delete("category");
              return (
                <Link
                  key={c.slug}
                  href={`?${p.toString()}`}
                  scroll={false}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                    on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                  }`}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: on ? "#fff" : c.color }} aria-hidden />
                  {c.zh}
                </Link>
              );
            })}
          </div>
        </div>
        <div className="hidden flex-wrap items-center gap-1.5 lg:flex">
          {CATEGORIES.slice(0, 8).map((c) => {
            const on = base.categories.includes(c.slug);
            const p = new URLSearchParams(keepQs);
            const cur = paramList(sp, "category");
            const nextCats = on ? cur.filter((x) => x !== c.slug) : [...cur, c.slug];
            if (nextCats.length) p.set("category", nextCats.join(",")); else p.delete("category");
            const href = `?${p.toString()}`;
            return (
              <Link
                key={c.slug}
                href={href}
                scroll={false}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                  on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: on ? "#fff" : c.color }} aria-hidden />
                {c.zh}
              </Link>
            );
          })}
        </div>
        <div className="flex min-w-0 max-w-full items-center gap-2 lg:ml-auto">
          <div className="inline-flex shrink-0 rounded-full border border-line bg-surface p-0.5">
            {(["online", "offline", "hybrid"] as const).map((m) => {
              const on = base.modes.includes(m);
              const p = new URLSearchParams(keepQs);
              const cur = paramList(sp, "mode");
              const nextM = on ? cur.filter((x) => x !== m) : [...cur, m];
              if (nextM.length) p.set("mode", nextM.join(",")); else p.delete("mode");
              return (
                <Link key={m} href={`?${p.toString()}`} scroll={false} className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium ${on ? "bg-ink text-white" : "text-muted hover:text-ink"}`}>
                  {modeLabel(m)}
                </Link>
              );
            })}
          </div>
          <SortSelect value={base.sort} basePath="/calendar" />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* Calendar */}
        <div className="min-w-0 space-y-6">
          <div className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2">
            <Link href={`/calendar?${withParam(keepQs, "m", ym(prev))}`} className="rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium hover:border-ink">
              ← 上 6 个月
            </Link>
            <span className="font-mono text-[12.5px] text-muted">
              {months[0].year}.{String(months[0].month0 + 1).padStart(2, "0")} – {lastM.year}.{String(lastM.month0 + 1).padStart(2, "0")}
            </span>
            <Link href={`/calendar?${withParam(keepQs, "m", ym(next))}`} className="rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium hover:border-ink">
              下 6 个月 →
            </Link>
          </div>

          {events.length === 0 ? (
            <div className="rounded-card border border-dashed border-line-strong px-6 py-16 text-center">
              <p className="text-[15px] font-semibold">当前筛选下没有赛事</p>
              <p className="mt-1 text-[13px] text-muted">放宽赛道或形式筛选，或回到列表页查看。</p>
              <Link href="/calendar" className="mt-4 inline-block rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white">清空筛选</Link>
            </div>
          ) : (
            months.map((m) => (
              <CalendarMonth key={`${m.year}-${m.month0}`} year={m.year} month0={m.month0} events={events} todayYmd={todayYmd} />
            ))
          )}

          {beyond.length > 0 ? (
            <section className="rounded-card border border-line bg-surface p-4">
              <h3 className="text-[15px] font-bold">更晚开始 <span className="ml-1 font-mono text-[12px] font-normal text-faint">{beyond.length} 场</span></h3>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {beyond.slice(0, 8).map((e) => (
                  <EventRowMini key={e.id} e={e} />
                ))}
              </div>
            </section>
          ) : null}

          {undated.length > 0 ? (
            <section className="rounded-card border border-line bg-surface p-4">
              <h3 className="text-[15px] font-bold">时间待定 <span className="ml-1 font-mono text-[12px] font-normal text-faint">{undated.length} 场</span></h3>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {undated.slice(0, 6).map((e) => (
                  <EventRowMini key={e.id} e={e} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right rail */}
        <aside className="space-y-5">
          <div className="rounded-card border border-line bg-surface p-4">
            <h3 className="text-[14px] font-bold">未来 30 天截止</h3>
            {closingSoon.length === 0 ? (
              <p className="mt-2 text-[13px] text-muted">暂无临近截止的赛事。</p>
            ) : (
              <ol className="mt-3 space-y-3">
                {closingSoon.map((e) => {
                  const iso = e.reg_deadline ?? e.start_at!;
                  return (
                    <li key={e.id}>
                      <Link href={`/events/${e.slug}`} className="group block">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-mono text-[11.5px] text-accent">{e.days_left ?? "?"} 天后</span>
                          <span className="truncate font-mono text-[11px] text-faint" title={e.reg_deadline ?? e.start_at ?? ""}>{iso.slice(5, 16).replace("T", " ")}</span>
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[13px] font-medium leading-snug group-hover:text-accent">{e.title}</div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
            <Link href="/?closing=7&sort=deadline" className="mt-3 inline-block text-[12.5px] font-medium text-muted hover:text-accent">查看 7 天内截止的全部赛事 →</Link>
          </div>

          <div className="rounded-card border border-line bg-surface p-4">
            <h3 className="mb-2 text-[14px] font-bold">赛道色点</h3>
            <CategoryLegend categories={CATEGORIES.slice(0, 13).map((c) => ({ slug: c.slug, label: c.zh, color: c.color }))} />
          </div>

          {past.length > 0 ? (
            <div className="rounded-card border border-line bg-surface p-4">
              <h3 className="text-[14px] font-bold">已开始 / 进行中 <span className="ml-1 font-mono text-[12px] font-normal text-faint">{past.length} 场</span></h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">已开始的活动仍会出现在日历中（以进行中的细条标出），但不会计入未来月份的提示。</p>
            </div>
          ) : null}
        </aside>
      </div>

      <p className="mt-8 text-center text-[12px] text-faint">日历中的日期均为活动开始日期（UTC）；截止时间请查看赛事详情页。</p>
    </div>
  );
}

function withParam(qs: string, key: string, value: string): string {
  const p = new URLSearchParams(qs);
  p.set(key, value);
  return p.toString();
}

import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { CATEGORIES } from "@/lib/taxonomy";
import { parseSearchParams, searchAll, type SearchQuery } from "@/lib/search";
import { paramList } from "@/lib/url";
import { buildCityPoints, getMapGeometry } from "@/lib/mapdata";
import { MapView } from "@/components/MapView";
import { SearchBar } from "@/components/SearchBar";
import { ViewTabs } from "@/components/ViewTabs";
import { modeLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "线下赛事地图 · 按城市找黑客松",
  description: "在地图上查看全球正在报名和即将开始的线下 / 混合黑客松。按城市聚合，点开即可看到该城市的全部赛事。",
};

type SP = Record<string, string | string[] | undefined>;

export default async function MapPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const base: SearchQuery = parseSearchParams({ ...sp, page: "1", size: "60" });
  // Map shows live events in an offline/hybrid mode with a known location.
  const modes = base.modes.filter((m) => m !== "online");
  const query: SearchQuery = { ...base, scope: "live", statuses: [], modes: modes.length ? modes : ["offline", "hybrid"], page: 1, pageSize: 60 };
  const db = getDb();
  const all = searchAll(db, query, new Date());
  const located = all.filter((e) => e.lat !== null && e.lng !== null);
  const points = buildCityPoints(located);
  const geometry = getMapGeometry();

  const qsBase = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "page" || k === "mode") continue;
    qsBase.set(k, Array.isArray(v) ? v.join(",") : v);
  }
  const keepQs = qsBase.toString();

  const selectedCats = paramList(sp, "category");
  const selectedModes = paramList(sp, "mode");
  const unlocated = all.length - located.length;

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-line pb-5 pt-7 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[26px] font-bold tracking-[-0.025em] sm:text-[32px]">赛事地图</h1>
            <ViewTabs sp={sp} active="map" />
          </div>
          <p className="mt-2 max-w-2xl text-[14px] text-muted">
            地图展示正在报名 / 即将开始的线下与混合赛事。每个圆点是一个城市，圆越大赛事越多；点击查看该城市的活动。
          </p>
        </div>
        <div className="w-full max-w-md md:w-[380px]">
          <Suspense fallback={<div className="h-[42px] rounded-2xl border border-line bg-surface" />}>
            <SearchBar initialQuery={base.q} size="sm" basePath="/map" />
          </Suspense>
        </div>
      </header>

      {/* One filter row above the map */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 w-full items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:w-auto lg:flex-wrap lg:overflow-visible">
          {CATEGORIES.slice(0, 8).map((c) => {
            const on = selectedCats.includes(c.slug);
            const p = new URLSearchParams(keepQs);
            const next = on ? selectedCats.filter((x) => x !== c.slug) : [...selectedCats, c.slug];
            if (next.length) p.set("category", next.join(",")); else p.delete("category");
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
        <div className="flex min-w-0 max-w-full items-center gap-2 lg:ml-auto">
          <div className="inline-flex rounded-full border border-line bg-surface p-0.5" role="group" aria-label="参与形式">
            {(["offline", "hybrid"] as const).map((m) => {
              const on = selectedModes.includes(m);
              const p = new URLSearchParams(keepQs);
              const cur = selectedModes.filter((x) => x !== "online");
              const next = on ? cur.filter((x) => x !== m) : [...cur, m];
              if (next.length) p.set("mode", next.join(",")); else p.delete("mode");
              return (
                <Link key={m} href={`?${p.toString()}`} scroll={false} className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium ${on ? "bg-ink text-white" : "text-muted hover:text-ink"}`}>
                  {modeLabel(m)}
                </Link>
              );
            })}
          </div>
          <span className="rounded-full bg-ink-soft px-2.5 py-1 font-mono text-[12px] font-semibold text-ink">{all.length} 场</span>
        </div>
      </div>

      <div className="mt-5">
        {points.length === 0 ? (
          <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center">
            <h2 className="text-[17px] font-bold">这个筛选组合下没有可定位的线下赛事</h2>
            <p className="mx-auto mt-1.5 max-w-md text-[13.5px] text-muted">
              当前筛选命中 {all.length} 场赛事，其中 {unlocated} 场是线上活动或地点待定。放宽赛道筛选，或去列表/日历视图查看全部。
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Link href="/map" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">查看全部线下赛事</Link>
              <Link href="/" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">回到列表</Link>
            </div>
          </div>
        ) : (
          <MapView geometry={geometry} points={points} totalLocated={located.length} totalAll={all.length} />
        )}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getIndexStats } from "@/lib/search";
import { categoryLabel } from "@/lib/taxonomy";
import { countryByCode } from "@/lib/geo";
import { cityHref, countryHref, topicHref } from "@/lib/landing";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "专题页 · 按城市、赛道与国家浏览黑客松",
  description: "HackDex 的专题落地页：按城市、赛道方向和国家/地区整理正在报名的黑客松与 AI 赛事。",
};

export default function LandingIndexPage() {
  const stats = getIndexStats(getDb());
  const topics = stats.categories.filter((c) => c.count > 0);
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-8">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">Topics · 专题</div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">按城市、赛道与国家找黑客松</h1>
        <p className="mt-3 max-w-3xl text-[14.5px] leading-relaxed text-muted">
          这些页面由索引数据实时生成：每一座有赛事的城市、每一个赛道方向、每一个国家/地区都有一个可被搜索引用的专题页，并在有新赛事收录时自动更新。
        </p>
      </header>

      <section className="mt-8">
        <h2 className="text-[18px] font-bold">按赛道方向</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {topics.map((c) => (
            <Link key={c.key} href={topicHref(c.key)} className="flex items-center justify-between rounded-xl border border-line bg-surface px-3.5 py-2.5 transition-colors hover:border-ink">
              <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: c.extra }} aria-hidden />
                {c.label}
              </span>
              <span className="font-mono text-[12px] text-muted">{c.count}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-[18px] font-bold">按城市</h2>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {stats.topCities.map((c) => (
            <Link key={c.key} href={cityHref(c.key)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium transition-colors hover:border-ink">
              {c.label} <span className="font-mono text-[11.5px] text-faint">{c.count}</span>
            </Link>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-faint">这里是赛事最多的城市；任何在索引里出现过的城市都有对应页面（URL 形如 /cities/上海）。</p>
      </section>

      <section className="mt-8">
        <h2 className="text-[18px] font-bold">按国家 / 地区</h2>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {stats.topCountries.map((c) => (
            <Link key={c.key} href={countryHref(c.key)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium transition-colors hover:border-ink">
              {c.label} <span className="font-mono text-[11.5px] text-faint">{c.count}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-10 rounded-card border border-line bg-surface p-5">
        <h2 className="text-[15px] font-bold">没有找到你的城市？</h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
          可以直接去 <Link href="/?sort=deadline" className="font-medium text-accent hover:underline">搜索页</Link> 用筛选器按城市、赛道、形式、报名费组合查询，或者
          <Link href="/submit" className="font-medium text-accent hover:underline">提交一场赛事</Link>；也可以在 <Link href="/feeds" className="font-medium text-accent hover:underline">订阅源</Link> 页把任意筛选保存为 RSS / ICS。
        </p>
        {countryByCode("IN") && categoryLabel("ai") ? null : null}
      </section>
    </div>
  );
}

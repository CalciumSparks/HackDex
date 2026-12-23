"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CATEGORIES, categoryLabel } from "@/lib/taxonomy";
import {
  buildProfileFrom,
  recommendEvents,
  type InterestProfile,
  type LightEvent,
  type Recommendation,
} from "@/lib/recommend";
import { cn, formatCny, deadlineHint, feeLabel, formatDateRangeZh } from "@/lib/format";
import { usePrefs, toggleInterest } from "@/lib/localStore";
import { Cover } from "./Cover";
import { FavoriteButton, DismissButton } from "./FavoriteButton";
import { StatusChip, ModeTag } from "./EventCard";

/**
 * "为你推荐" block. All scoring happens in the browser from localStorage prefs
 * against the `candidates` passed by the server — no extra network requests.
 */
export function Recommendations({
  candidates,
  limit = 6,
  heading = "为你推荐",
  compact = false,
}: {
  candidates: LightEvent[];
  limit?: number;
  heading?: string;
  compact?: boolean;
}) {
  const { favorites, dismissed, interests, recent, ready } = usePrefs();

  const byId = useMemo(() => {
    const m = new Map<number, LightEvent>();
    for (const c of candidates) m.set(c.id, c);
    return m;
  }, [candidates]);

  const profile: InterestProfile = useMemo(() => {
    const pick = (ids: number[]) => ids.map((id) => byId.get(id)).filter((e): e is LightEvent => !!e);
    return buildProfileFrom({
      favorites: pick(favorites),
      dismissed: pick(dismissed),
      viewed: pick(recent),
      interests: {
        categories: interests.categories,
        cities: interests.cities,
        modes: interests.modes,
      },
    });
  }, [byId, favorites, dismissed, recent, interests]);

  const excludeIds = useMemo(() => new Set<number>([...favorites, ...dismissed]), [favorites, dismissed]);

  const recs = useMemo<Recommendation<LightEvent>[]>(() => {
    if (candidates.length === 0) return [];
    return recommendEvents(candidates, profile, excludeIds, limit);
  }, [candidates, profile, excludeIds, limit]);

  const selectedCats = interests.categories;
  const selectedTotal = interests.categories.length + interests.cities.length + interests.modes.length;
  const hasExplicit = selectedTotal > 0;
  // Show the onboarding picker only when we have nothing at all to go on.
  const onboarding = ready && !hasExplicit && favorites.length === 0 && recent.length === 0;
  // Once we do have signal, keep nudging for categories until there are at least 3.
  const showPicker = ready && !onboarding && selectedCats.length < 3;

  return (
    <section
      className={cn("mt-8 scroll-mt-20", compact ? "" : "rounded-card border border-line bg-surface/70 p-4 sm:p-5")}
      aria-labelledby="rec-heading"
      data-recommendations
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="rec-heading" className="flex items-center gap-2 text-[18px] font-bold tracking-[-0.01em] sm:text-[20px]">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12 3 2.4 5.4L20 9.3l-4.2 3.9 1.2 5.8L12 16.2 7 19l1.2-5.8L4 9.3l5.6-.9L12 3z" />
              </svg>
            </span>
            {heading}
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">
            根据你在本机浏览器里的收藏、浏览与兴趣生成，不会上传任何数据。
          </p>
        </div>
        <Link href="/me" className="shrink-0 rounded-xl border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink">
          查看全部推荐 →
        </Link>
      </div>

      {!ready ? (
        <RecommendationSkeleton />
      ) : onboarding ? (
        <InterestPicker
          selected={selectedCats}
          hint={
            selectedTotal === 0
              ? "先选 3 个你感兴趣的方向，马上为你生成推荐。"
              : `已选 ${selectedTotal} 个，再选 ${Math.max(0, 3 - selectedTotal)} 个，推荐会更准。`
          }
        />
      ) : (
        <>
          {showPicker ? (
            <IndustryQuickAdd selected={selectedCats} selectedCount={selectedTotal} />
          ) : null}
          {recs.length > 0 ? (
            <div
              className={cn(
                compact
                  ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                  : "-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 no-scrollbar md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0",
              )}
            >
              {recs.map((r, i) => (
                <RecommendationCard key={r.event.id} rec={r} rank={i} />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface px-4 py-6 text-center text-[13px] text-muted">
              暂时没有可推荐的可报名赛事。
              {profile.categories && Object.keys(profile.categories).length === 0 ? " 试着在「我的 HackDex」里添加兴趣。" : ""}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function InterestPicker({ selected, hint }: { selected: string[]; hint: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3.5 sm:p-4">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink text-white" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
            <circle cx="12" cy="12" r="3.2" />
          </svg>
        </span>
        <div className="min-w-0">
          <div className="text-[14.5px] font-bold">让我们认识一下你</div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
            点选你感兴趣的方向（可多选）。也可以直接收藏或浏览任意赛事，我们会自动学习你的偏好。
          </p>
        </div>
      </div>
      <p className="mt-3 text-[12px] font-medium text-accent">{hint}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => {
          const on = selected.includes(c.slug);
          return (
            <InterestChip key={c.slug} slug={c.slug} active={on} onClick={() => toggleInterest("categories", c.slug)} />
          );
        })}
      </div>
    </div>
  );
}

function IndustryQuickAdd({ selected, selectedCount }: { selected: string[]; selectedCount: number }) {
  const remaining = CATEGORIES.filter((c) => !selected.includes(c.slug));
  if (remaining.length === 0) return null;
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="shrink-0 text-[12px] text-faint">
        {selectedCount < 3 ? `再选 ${3 - selectedCount} 个兴趣让推荐更准：` : "补充兴趣："}
      </span>
      <div className="-mr-4 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pr-4 no-scrollbar">
        {remaining.slice(0, 8).map((c) => (
          <InterestChip key={c.slug} slug={c.slug} active={false} onClick={() => toggleInterest("categories", c.slug)} small />
        ))}
      </div>
    </div>
  );
}

function InterestChip({ slug, active, onClick, small = false }: { slug: string; active: boolean; onClick: () => void; small?: boolean }) {
  const c = categoryLabel(slug);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium transition-colors",
        small ? "px-2.5 py-1 text-[12px]" : "px-3 py-1.5 text-[12.5px]",
        active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink",
      )}
    >
      <span className="h-2 w-2 rounded-full" style={{ background: active ? "currentColor" : c.color }} aria-hidden />
      {c.zh}
      {active ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m5 12 5 5L20 7" />
        </svg>
      ) : null}
    </button>
  );
}

export function RecommendationCard({ rec, rank }: { rec: Recommendation<LightEvent>; rank: number }) {
  const e = rec.event;
  const hint = deadlineHint(e.days_left, e.status);
  const prize = e.prize_cny && e.prize_cny > 0 ? formatCny(e.prize_cny) : null;
  const fee = feeLabel(e);
  const dateText = formatDateRangeZh(e.start_date, e.end_date);
  const place = e.mode === "online" ? "线上" : e.city || e.country || null;

  return (
    <article
      className="group relative flex w-[264px] shrink-0 snap-start flex-col overflow-hidden rounded-card border border-line bg-surface transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card-hover md:w-auto"
      data-event-id={e.id}
      data-rec-rank={rank}
    >
      <Link href={`/events/${e.slug}`} className="absolute inset-0 z-10" aria-label={e.title} />

      <div className="relative">
        <Cover
          src={e.cover_image}
          seed={e.categories[0] ?? e.title}
          label={e.organizer ?? e.categories[0] ?? "HD"}
          className="h-[84px]"
          size="sm"
        />
        <FavoriteButton eventId={e.id} variant="icon" className="absolute right-2 top-2 z-20" />
        {rec.score > 0 ? (
          <span className="absolute left-2 top-2 z-20 rounded-full bg-ink/85 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-white backdrop-blur-sm">
            匹配 {Math.min(99, Math.round(rec.score))}%
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
          <ModeTag mode={e.mode} />
          {e.categories[0] ? (
            <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: categoryLabel(e.categories[0]).color }} aria-hidden />
              {categoryLabel(e.categories[0]).zh}
            </span>
          ) : null}
        </div>

        <h3 className="text-[14.5px] font-bold leading-[1.3] tracking-[-0.01em] text-ink line-clamp-2 group-hover:text-accent">
          {e.title}
        </h3>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            {dateText}
          </span>
          {place ? <span>· {place}</span> : null}
          {prize ? <span className="font-mono font-semibold text-ink">· ¥{prize}</span> : null}
          {fee.kind === "free" ? <span className="font-medium text-green">· 免费</span> : fee.kind === "paid" ? <span className="font-medium text-amber">· 报名费 {fee.text}</span> : null}
        </div>

        {hint && e.status !== "closing_soon" ? <div className="text-[11.5px] text-faint">{hint}</div> : null}

        {rec.reasons.length > 0 ? (
          <ul className="mt-auto flex flex-wrap gap-1.5 border-t border-line/70 pt-2.5" aria-label="推荐理由">
            {rec.reasons.map((r, i) => (
              <li
                key={r}
                className={cn(
                  "inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                  i === 0 ? "bg-accent-soft text-accent" : "bg-ink-soft text-muted",
                )}
              >
                <span className="h-1 w-1 shrink-0 rounded-full bg-current" aria-hidden />
                <span className="truncate">{r}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="relative z-20 flex items-center justify-between gap-2 text-[11.5px] text-faint">
          <span className="pointer-events-none truncate">{e.organizer ?? "主办方未注明"}</span>
          <DismissButton eventId={e.id} />
        </div>
      </div>
    </article>
  );
}

function RecommendationSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden md:grid md:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className={cn("h-[210px] w-[264px] shrink-0 animate-pulse rounded-card border border-line bg-surface md:w-auto", i > 0 && "hidden sm:block")}>
          <div className="h-[84px] rounded-t-card bg-ink-soft" />
          <div className="space-y-2 p-3.5">
            <div className="h-3 w-2/3 rounded bg-ink-soft" />
            <div className="h-3 w-1/2 rounded bg-ink-soft" />
            <div className="h-3 w-full rounded bg-ink-soft" />
          </div>
        </div>
      ))}
    </div>
  );
}

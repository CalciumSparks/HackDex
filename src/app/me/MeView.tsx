"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, categoryLabel, MODE_LABELS, type Mode } from "@/lib/taxonomy";
import {
  buildProfileFrom,
  recommendEvents,
  summarizeProfile,
  type LightEvent,
  type Recommendation,
} from "@/lib/recommend";
import { cn, deadlineHint, formatCny, formatDateRangeZh, modeLabel } from "@/lib/format";
import {
  clearAll,
  removeFavorite,
  restoreDismissed,
  setInterests,
  toggleInterest,
  usePrefs,
} from "@/lib/localStore";
import { Cover } from "@/components/Cover";
import { StatusChip } from "@/components/EventCard";
import { FavoriteButton } from "@/components/FavoriteButton";
import { RecommendationCard } from "@/components/Recommendations";

const MODES: Mode[] = ["online", "offline", "hybrid"];

export function MeView({ candidates }: { candidates: LightEvent[] }) {
  const { favorites, dismissed, interests, recent, ready } = usePrefs();
  const [extra, setExtra] = useState<Record<number, LightEvent>>({});
  const [confirmClear, setConfirmClear] = useState(false);

  const candMap = useMemo(() => {
    const m = new Map<number, LightEvent>();
    for (const c of candidates) m.set(c.id, c);
    return m;
  }, [candidates]);

  const resolve = (id: number): LightEvent | undefined => candMap.get(id) ?? extra[id];

  // Hydrate any saved/viewed ids that are no longer part of the live candidate list
  // (e.g. ended events the user favorited earlier) through the by-ids API.
  const missing = useMemo(() => {
    const seen = new Set<number>();
    const out: number[] = [];
    for (const id of [...favorites, ...dismissed, ...recent]) {
      if (!candMap.has(id) && !(id in extra) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }, [favorites, dismissed, recent, candMap, extra]);
  const missingKey = missing.slice(0, 60).join(",");

  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    const ids = missingKey.split(",").map(Number).filter((n) => Number.isFinite(n));
    fetch(`/api/events/by-ids?ids=${ids.join(",")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; items?: LightEvent[] } | null) => {
        if (!alive || !data?.items) return;
        setExtra((prev) => {
          const next = { ...prev };
          for (const it of data.items!) next[it.id] = it;
          return next;
        });
      })
      .catch(() => {
        /* offline / error: keep whatever we already have */
      });
    return () => {
      alive = false;
    };
  }, [missingKey]);

  const resolvedFavorites = useMemo(
    () => favorites.map(resolve).filter((e): e is LightEvent => !!e),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favorites, candMap, extra],
  );
  const resolvedDismissed = useMemo(
    () => dismissed.map(resolve).filter((e): e is LightEvent => !!e),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dismissed, candMap, extra],
  );
  const resolvedRecent = useMemo(
    () => recent.map(resolve).filter((e): e is LightEvent => !!e),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recent, candMap, extra],
  );

  const profile = useMemo(
    () =>
      buildProfileFrom({
        favorites: resolvedFavorites,
        dismissed: resolvedDismissed,
        viewed: resolvedRecent,
        interests: {
          categories: interests.categories,
          cities: interests.cities,
          modes: interests.modes,
        },
      }),
    [resolvedFavorites, resolvedDismissed, resolvedRecent, interests],
  );
  const summary = useMemo(() => summarizeProfile(profile, 5), [profile]);

  const excludeIds = useMemo(() => new Set<number>([...favorites, ...dismissed]), [favorites, dismissed]);
  const recs = useMemo<Recommendation<LightEvent>[]>(
    () => recommendEvents(candidates, profile, excludeIds, 12),
    [candidates, profile, excludeIds],
  );

  const hasSignal =
    Object.keys(profile.categories).length > 0 ||
    Object.keys(profile.cities).length > 0 ||
    Object.keys(profile.modes).length > 0 ||
    profile.priceBias > 0 ||
    profile.freeBias > 0;

  const cityOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidates) {
      if (c.city) counts.set(c.city, (counts.get(c.city) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([city]) => city);
  }, [candidates]);

  const totalFavs = favorites.length;
  const totalDismissed = dismissed.length;
  const totalRecent = recent.length;
  const totalInterests = interests.categories.length + interests.cities.length + interests.modes.length;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-4 sm:px-6">
      {/* Header */}
      <header className="border-b border-line pb-5 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">My HackDex · 个人中心</div>
            <h1 className="mt-1.5 text-[26px] font-bold tracking-[-0.025em] sm:text-[32px]">我的 HackDex</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              收藏、浏览记录与兴趣画像都保存在这台设备的浏览器里，不会上传。我们会据此在同页底部生成
              <Link href="/#recommendations" className="mx-1 text-accent hover:underline">
                为你推荐
              </Link>
              列表。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/" className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-ink">
              ← 返回发现页
            </Link>
            {ready && totalFavs + totalDismissed + totalRecent + totalInterests > 0 ? (
              confirmClear ? (
                <span className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearAll();
                      setExtra({});
                      setConfirmClear(false);
                    }}
                    className="rounded-xl bg-accent px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-accent/90"
                  >
                    确认清空全部
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-[13px] font-medium text-muted hover:border-ink hover:text-ink"
                  >
                    取消
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-muted transition-colors hover:border-accent hover:text-accent"
                >
                  清空本机数据
                </button>
              )
            ) : null}
          </div>
        </div>

        {ready ? (
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="收藏" value={totalFavs} accent={totalFavs > 0} />
            <Stat label="兴趣" value={totalInterests} />
            <Stat label="浏览记录" value={totalRecent} />
            <Stat label="已隐藏" value={totalDismissed} />
          </div>
        ) : null}
      </header>

      {!ready ? (
        <MeSkeleton />
      ) : (
        <div className="mt-7 space-y-10">
          {/* Shortcut to recommendations */}
          <section id="recommendations" className="scroll-mt-20">
            <SectionHead
              title="为你推荐"
              count={recs.length}
              desc="结合你的收藏、浏览与兴趣方向，从当前可报名的赛事中实时计算。"
              right={
                hasSignal ? null : (
                  <span className="rounded-full bg-amber-soft px-2.5 py-1 text-[12px] font-medium text-amber">还没有偏好信号</span>
                )
              }
            />
            {recs.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {recs.map((r, i) => (
                  <RecommendationCard key={r.event.id} rec={r} rank={i} />
                ))}
              </div>
            ) : (
              <EmptyBox
                title="暂时算不出推荐"
                body="先收藏几个赛事，或选几个兴趣方向，我们会立刻根据这些信号为你排序。"
              />
            )}
          </section>

          {/* Interests */}
          <section id="interests" className="scroll-mt-20">
            <SectionHead
              title="我的关注"
              count={totalInterests}
              desc="点选你关心的赛道、参与形式和城市；它们会直接参与推荐打分。"
            />
            <div className="space-y-4 rounded-card border border-line bg-surface p-4 sm:p-5">
              <ChipGroup label="赛道方向" hint="13 个赛道 · 点击切换">
                {CATEGORIES.map((c) => (
                  <ToggleChip
                    key={c.slug}
                    active={interests.categories.includes(c.slug)}
                    onClick={() => toggleInterest("categories", c.slug)}
                    color={c.color}
                    label={c.zh}
                  />
                ))}
              </ChipGroup>

              <ChipGroup label="参与形式" hint="线上 / 线下 / 混合">
                {MODES.map((m) => (
                  <ToggleChip
                    key={m}
                    active={interests.modes.includes(m)}
                    onClick={() => toggleInterest("modes", m)}
                    label={MODE_LABELS[m].zh}
                  />
                ))}
              </ChipGroup>

              <ChipGroup label="关注城市" hint={cityOptions.length > 0 ? "来自当前可报名赛事的热门城市" : "暂无城市数据"}>
                {cityOptions.map((city) => (
                  <ToggleChip
                    key={city}
                    active={interests.cities.includes(city)}
                    onClick={() => toggleInterest("cities", city)}
                    label={city}
                  />
                ))}
                {interests.cities
                  .filter((c) => !cityOptions.includes(c))
                  .map((city) => (
                    <ToggleChip key={city} active onClick={() => toggleInterest("cities", city)} label={`${city}（已选）`} />
                  ))}
              </ChipGroup>

              {interests.follows.length > 0 ? (
                <ChipGroup label="已保存的筛选订阅" hint="来自订阅保存的筛选条件">
                  {interests.follows.map((f) => (
                    <span
                      key={f.qs + f.label}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-1 text-[12.5px] font-medium"
                    >
                      <Link href={f.qs ? `/?${f.qs}` : "/"} className="hover:text-accent">
                        {f.label}
                      </Link>
                      <button
                        type="button"
                        aria-label={`移除 ${f.label}`}
                        onClick={() => setInterests({ follows: interests.follows.filter((x) => !(x.label === f.label && x.qs === f.qs)) })}
                        className="ml-0.5 text-faint hover:text-accent"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </ChipGroup>
              ) : null}

              {hasSignal && summary.categories.length > 0 ? (
                <div className="border-t border-line pt-3.5">
                  <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">当前兴趣画像（自动学习）</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {summary.categories.map((c) => (
                      <span key={c.slug} className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: categoryLabel(c.slug).color }} aria-hidden />
                        {c.label}
                        <span className="font-mono text-[10.5px] opacity-70">{Math.round(c.weight * 100)}</span>
                      </span>
                    ))}
                    {summary.cities.map((c) => (
                      <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-ink-soft px-2.5 py-1 text-[12px] font-medium text-muted">
                        城市：{c.key}
                      </span>
                    ))}
                    {summary.modes.map((m) => (
                      <span key={m.key} className="inline-flex items-center gap-1 rounded-full bg-ink-soft px-2.5 py-1 text-[12px] font-medium text-muted">
                        {m.label}
                      </span>
                    ))}
                    {profile.freeBias >= 0.6 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-green-soft px-2.5 py-1 text-[12px] font-medium text-green">
                        偏好免费赛事
                      </span>
                    ) : null}
                    {profile.priceBias >= 0.6 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-soft px-2.5 py-1 text-[12px] font-medium text-amber">
                        关注高奖金赛事
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          {/* Favorites */}
          <section id="favorites" className="scroll-mt-20">
            <SectionHead
              title="我的收藏"
              count={totalFavs}
              desc="收藏的赛事会保留在这里，即使已经结束；点卡片右上角的心形可随时取消。"
            />
            {totalFavs === 0 ? (
              <EmptyBox
                title="还没有收藏"
                body="在发现页或赛事详情页点击 ♥ 即可收藏。收藏会同时作为推荐信号（每收藏 1 场计 5 分权重）。"
                action={{ href: "/", label: "去发现赛事" }}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {favorites.map((id) => {
                  const e = resolve(id);
                  return e ? (
                    <SavedCard key={id} e={e} onRemove={() => removeFavorite(id)} removeLabel="取消收藏" />
                  ) : (
                    <SavedMissing key={id} id={id} onRemove={() => removeFavorite(id)} />
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent */}
          <section id="recent" className="scroll-mt-20">
            <SectionHead
              title="浏览记录"
              count={totalRecent}
              desc="最近在详情页打开过的赛事（最多保留 30 条），用于学习你的偏好。"
            />
            {totalRecent === 0 ? (
              <EmptyBox title="还没有浏览记录" body="打开任意赛事详情页后，会自动记录在这里。" action={{ href: "/", label: "去逛逛" }} />
            ) : (
              <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                {recent.map((id, idx) => {
                  const e = resolve(id);
                  return e ? (
                    <RecentRow key={id} e={e} rank={idx + 1} />
                  ) : (
                    <li key={id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px] text-faint">
                      <span>赛事 #{id}（可能已下架或合并）</span>
                      <FavoriteButton eventId={id} variant="icon" className="static" />
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Dismissed */}
          <section id="dismissed" className="scroll-mt-20">
            <SectionHead
              title="已隐藏（不感兴趣）"
              count={totalDismissed}
              desc="在推荐卡片上点「不感兴趣」后，赛事会从这里隐藏，不再出现在推荐里；可随时恢复。"
            />
            {totalDismissed === 0 ? (
              <EmptyBox title="没有隐藏的赛事" body="在推荐卡片底部点击「不感兴趣」即可隐藏一场赛事，并减少同类推荐。" />
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                {dismissed.map((id) => {
                  const e = resolve(id);
                  return (
                    <li key={id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        {e ? (
                          <Link href={`/events/${e.slug}`} className="block truncate text-[14px] font-semibold hover:text-accent">
                            {e.title}
                          </Link>
                        ) : (
                          <span className="text-[13.5px] text-faint">赛事 #{id}</span>
                        )}
                        {e ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                            <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
                            <span>{formatDateRangeZh(e.start_date, e.end_date)}</span>
                            <span>· {e.mode === "online" ? "线上" : e.city || e.country || modeLabel(e.mode)}</span>
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => restoreDismissed(id)}
                        className="shrink-0 rounded-xl border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink"
                      >
                        恢复显示
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <p className="border-t border-line pt-5 text-[12px] leading-relaxed text-faint">
            隐私说明：以上全部数据仅存储在当前浏览器的 localStorage（键名以 <span className="font-mono">hackdex:</span> 开头），清除浏览器数据或点击「清空本机数据」即可删除，HackDex 服务器不会收到这些内容。
          </p>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={cn("rounded-xl border px-3.5 py-2.5", accent ? "border-accent/30 bg-accent-soft/70" : "border-line bg-surface")}>
      <div className={cn("font-mono text-[20px] font-bold leading-none", accent ? "text-accent" : "text-ink")}>{value}</div>
      <div className="mt-1 text-[11.5px] text-muted">{label}</div>
    </div>
  );
}

function SectionHead({ title, count, desc, right }: { title: string; count?: number; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[18px] font-bold tracking-[-0.01em]">
          {title}
          {typeof count === "number" ? (
            <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[11.5px] font-semibold text-muted">{count}</span>
          ) : null}
        </h2>
        {desc ? <p className="mt-1 text-[12.5px] text-muted">{desc}</p> : null}
      </div>
      {right}
    </div>
  );
}

function ChipGroup({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[13px] font-semibold text-ink">{label}</span>
        {hint ? <span className="text-[11.5px] text-faint">{hint}</span> : null}
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function ToggleChip({ active, onClick, label, color }: { active: boolean; onClick: () => void; label: string; color?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
        active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink",
      )}
    >
      {color ? <span className="h-2 w-2 rounded-full" style={{ background: active ? "currentColor" : color }} aria-hidden /> : null}
      {label}
      {active ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m5 12 5 5L20 7" />
        </svg>
      ) : null}
    </button>
  );
}

function EmptyBox({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-5 py-8 text-center">
      <div className="mx-auto grid h-10 w-10 place-items-center rounded-2xl bg-ink-soft text-muted" aria-hidden>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />
        </svg>
      </div>
      <div className="mt-3 text-[15px] font-bold">{title}</div>
      <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">{body}</p>
      {action ? (
        <Link href={action.href} className="mt-4 inline-flex rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** Compact saved-event card with a remove action (used for favorites). */
function SavedCard({ e, onRemove, removeLabel }: { e: LightEvent; onRemove: () => void; removeLabel: string }) {
  const hint = deadlineHint(e.days_left, e.status);
  const prize = e.prize_cny && e.prize_cny > 0 ? formatCny(e.prize_cny) : null;
  const isEnded = e.status === "ended" || e.status === "closed" || e.status === "unknown";
  return (
    <article className={cn("group relative flex overflow-hidden rounded-card border border-line bg-surface transition-all hover:border-line-strong hover:shadow-card-hover", isEnded && "opacity-80")}>
      <Link href={`/events/${e.slug}`} className="absolute inset-0 z-10" aria-label={e.title} />
      <Cover src={e.cover_image} seed={e.categories[0] ?? e.title} label={e.organizer ?? "HD"} className="h-auto w-[92px] shrink-0" size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
          {e.categories[0] ? <span className="truncate text-[11.5px] text-muted">{categoryLabel(e.categories[0]).zh}</span> : null}
        </div>
        <h3 className="text-[14px] font-bold leading-[1.3] text-ink line-clamp-2 group-hover:text-accent">{e.title}</h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted">
          <span>{formatDateRangeZh(e.start_date, e.end_date)}</span>
          <span>· {e.mode === "online" ? "线上" : e.city || e.country || modeLabel(e.mode)}</span>
          {prize ? <span className="font-mono font-semibold text-ink">· ¥{prize}</span> : null}
        </div>
        {hint && !isEnded ? <div className="text-[11.5px] text-faint">{hint}</div> : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="truncate text-[11.5px] text-faint">{e.organizer ?? "主办方未注明"}</span>
          <button
            type="button"
            onClick={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              onRemove();
            }}
            className="relative z-20 shrink-0 rounded-lg border border-line bg-surface px-2 py-1 text-[11.5px] font-medium text-muted transition-colors hover:border-accent hover:text-accent"
          >
            {removeLabel}
          </button>
        </div>
      </div>
    </article>
  );
}

function SavedMissing({ id, onRemove }: { id: number; onRemove: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-card border border-dashed border-line-strong bg-surface/70 px-4 py-4">
      <div className="min-w-0">
        <div className="text-[13.5px] font-semibold">赛事 #{id}</div>
        <div className="mt-0.5 text-[12px] text-muted">正在读取或该赛事已下架 / 合并</div>
      </div>
      <button type="button" onClick={onRemove} className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-muted hover:border-accent hover:text-accent">
        移除
      </button>
    </div>
  );
}

function RecentRow({ e, rank }: { e: LightEvent; rank: number }) {
  return (
    <li>
      <Link href={`/events/${e.slug}`} className="group flex min-w-0 items-center gap-3 px-4 py-3 transition-colors hover:bg-paper">
        <span className="w-5 shrink-0 font-mono text-[11.5px] text-faint">{rank}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold group-hover:text-accent">{e.title}</div>
          <div className="mt-0.5 flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[12px] text-muted">
            <span className="shrink-0">{modeLabel(e.mode)}</span>
            {e.mode !== "online" && (e.city || e.country) ? <span className="shrink-0">· {e.city || e.country}</span> : null}
            <span className="shrink-0">· {formatDateRangeZh(e.start_date, e.end_date)}</span>
          </div>
        </div>
        <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
      </Link>
    </li>
  );
}

function MeSkeleton() {
  return (
    <div className="mt-7 space-y-8" aria-hidden>
      <div className="h-56 animate-pulse rounded-card border border-line bg-surface" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-card border border-line bg-surface" />
        ))}
      </div>
    </div>
  );
}

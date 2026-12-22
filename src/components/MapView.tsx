"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CityPoint, MapGeometry } from "@/lib/mapdata";
import type { EventView } from "@/lib/types";
import { categoryLabel } from "@/lib/taxonomy";
import { StatusChip } from "./EventCard";
import { formatDateRangeZh, formatCny } from "@/lib/format";

const SERIES_COLOR = "#257de0"; // validated categorical slot 1 (light, #ffffff surface)

function radiusFor(count: number): number {
  // sqrt area scaling; clamped between 5 and 26 px on a 1000-wide canvas.
  return Math.max(5, Math.min(26, 3.2 * Math.sqrt(count) + 3));
}

export function MapView({ geometry, points, totalLocated, totalAll }: { geometry: MapGeometry; points: CityPoint[]; totalLocated: number; totalAll: number }) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const maxCount = useMemo(() => Math.max(1, ...points.map((p) => p.count)), [points]);
  const active = points.find((p) => p.key === activeKey) ?? null;
  const hovered = points.find((p) => p.key === hoverKey) ?? null;

  // Draw biggest (most events) first so small dots stay clickable on top.
  const drawOrder = useMemo(() => [...points].sort((a, b) => b.count - a.count), [points]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
      <div className="min-w-0">
        <div className="relative overflow-hidden rounded-card border border-line bg-surface">
          {/* Map canvas — responsive via viewBox */}
          <svg viewBox={`0 0 ${geometry.width} ${geometry.height}`} className="block h-auto w-full" role="img" aria-label={`线下赛事分布地图，共 ${points.length} 个城市`}>
            <rect width={geometry.width} height={geometry.height} fill="#ffffff" />
            <path d={geometry.graticule} fill="none" stroke="#eceae3" strokeWidth="0.6" />
            <g>
              {geometry.countries.map((c) => (
                <path key={c.id} d={c.d} fill="#f1efe8" stroke="#d6d3c8" strokeWidth="0.5" strokeLinejoin="round" />
              ))}
            </g>
            <path d={geometry.borders} fill="none" stroke="#d6d3c8" strokeWidth="0.5" strokeLinejoin="round" />

            {/* City markers: hit area larger than the visible mark */}
            {drawOrder.map((p) => {
              const r = radiusFor(p.count);
              const isActive = activeKey === p.key;
              const isHover = hoverKey === p.key;
              return (
                <g
                  key={p.key}
                  transform={`translate(${p.x},${p.y})`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverKey(p.key)}
                  onMouseLeave={() => setHoverKey((k) => (k === p.key ? null : k))}
                  onClick={() => setActiveKey((k) => (k === p.key ? null : p.key))}
                  onFocus={() => setHoverKey(p.key)}
                  onBlur={() => setHoverKey((k) => (k === p.key ? null : k))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveKey((k) => (k === p.key ? null : p.key));
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`${p.city}：${p.count} 场赛事`}
                >
                  {/* 24px-ish transparent hit target */}
                  <circle r={Math.max(r + 8, 14)} fill="transparent" />
                  {(isActive || isHover) ? <circle r={r + 5} fill={SERIES_COLOR} opacity={0.18} /> : null}
                  {/* 2px surface ring keeps overlapping dots legible */}
                  <circle r={r + 2} fill="#ffffff" />
                  <circle r={r} fill={SERIES_COLOR} opacity={isActive ? 1 : 0.86} />
                  {p.count >= Math.max(3, maxCount * 0.25) ? (
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.max(9, Math.min(13, r * 0.95))}
                      fontWeight={700}
                      fill="#ffffff"
                      style={{ pointerEvents: "none", fontFamily: "JetBrains Mono, monospace" }}
                    >
                      {p.count}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {/* Floating tooltip (hover) — value leads, label follows */}
          {hovered && hovered.key !== activeKey ? (
            <div
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-lg border border-line bg-surface px-2.5 py-1.5 shadow-pop"
              style={{ left: `${(hovered.x / geometry.width) * 100}%`, top: `calc(${(hovered.y / geometry.height) * 100}% - 14px)` }}
            >
              <div className="font-mono text-[15px] font-bold leading-none text-ink">{hovered.count} 场</div>
              <div className="mt-1 whitespace-nowrap text-[12px] text-muted">
                {hovered.city}
                {hovered.country ? ` · ${hovered.country}` : ""}
              </div>
            </div>
          ) : null}

          {/* Legend + note overlay */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-line bg-surface/90 px-2.5 py-1.5 text-[11.5px] text-muted backdrop-blur">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: SERIES_COLOR }} aria-hidden />
              圆越大 = 该城市赛事越多
            </span>
            <span className="hidden text-faint sm:inline">点圆点查看赛事</span>
          </div>
        </div>

        <p className="mt-2.5 text-[12px] text-faint">
          已定位 {totalLocated} 场线下 / 混合赛事（{points.length} 个城市），另有 {Math.max(0, totalAll - totalLocated)} 场线上或地点待定。坐标来自来源页或地理编码表估算，仅供城市级参考。
        </p>
      </div>

      {/* Side panel: selected city or ranked list */}
      <aside className="min-w-0">
        {active ? (
          <div className="rounded-card border border-line bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">已选城市</div>
                <h3 className="mt-0.5 text-[20px] font-bold tracking-[-0.01em]">{active.city}</h3>
                <p className="text-[13px] text-muted">
                  {active.country}
                  {active.cityEn && active.cityEn !== active.city ? ` · ${active.cityEn}` : ""} · {active.count} 场
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveKey(null)}
                className="rounded-lg border border-line px-2 py-1 text-[12px] text-muted hover:border-ink hover:text-ink"
              >
                关闭
              </button>
            </div>
            <ul className="mt-3 space-y-2.5 border-t border-line pt-3">
              {active.events.slice(0, 8).map((e) => (
                <CityEventRow key={e.id} e={e} />
              ))}
            </ul>
            {active.events.length > 8 ? (
              <Link href={`/?city=${encodeURIComponent(active.city)}`} className="mt-3 inline-block text-[12.5px] font-medium text-accent hover:underline">
                查看 {active.city} 全部 {active.events.length} 场赛事 →
              </Link>
            ) : active.city !== "未知" ? (
              <Link href={`/?city=${encodeURIComponent(active.city)}`} className="mt-3 inline-block text-[12.5px] font-medium text-muted hover:text-accent">
                在列表页筛选 {active.city} →
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface p-4">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">城市排行</div>
            <p className="mt-1 text-[12.5px] text-muted">按线下 / 混合赛事数量排序。点击城市在地图上定位。</p>
            <ol className="mt-3 space-y-0.5">
              {points.slice(0, 18).map((p, i) => (
                <li key={p.key}>
                  <button
                    type="button"
                    onClick={() => setActiveKey(p.key)}
                    onMouseEnter={() => setHoverKey(p.key)}
                    onMouseLeave={() => setHoverKey((k) => (k === p.key ? null : k))}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
                      hoverKey === p.key ? "bg-ink-soft" : "hover:bg-ink-soft"
                    }`}
                  >
                    <span className="w-5 shrink-0 font-mono text-[11px] text-faint">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{p.city}<span className="ml-1.5 font-normal text-faint">{p.countryCode ?? ""}</span></span>
                    {/* Single-hue magnitude bar, no per-row color */}
                    <span className="relative h-[5px] w-16 shrink-0 overflow-hidden rounded-full bg-ink-soft" aria-hidden>
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(6, (p.count / maxCount) * 100)}%`, background: SERIES_COLOR }} />
                    </span>
                    <span className="w-6 shrink-0 text-right font-mono text-[12px] tabular-nums">{p.count}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
    </div>
  );
}

function CityEventRow({ e }: { e: EventView }) {
  return (
    <li>
      <Link href={`/events/${e.slug}`} className="group block">
        <div className="flex items-center gap-1.5">
          <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
          {e.categories[0] ? (
            <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: categoryLabel(e.categories[0]).color }} aria-hidden />
              {categoryLabel(e.categories[0]).zh}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 line-clamp-2 text-[13.5px] font-semibold leading-snug group-hover:text-accent">{e.title}</div>
        <div className="mt-0.5 text-[12px] text-muted">
          {formatDateRangeZh(e.start_date, e.end_date)}
          {e.prize_cny && e.prize_cny > 0 ? <span className="font-mono"> · ¥{formatCny(e.prize_cny)}</span> : null}
        </div>
      </Link>
    </li>
  );
}

import Link from "next/link";
import type { EventView } from "@/lib/types";
import { categoryLabel } from "@/lib/taxonomy";
import { cn, modeLabel } from "@/lib/format";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function ymd(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Monday-first weekday index (0 = Monday). */
function weekdayIndex(year: number, month0: number, day: number): number {
  const dow = new Date(Date.UTC(year, month0, day)).getUTCDay(); // 0 = Sunday
  return (dow + 6) % 7;
}

/** Group events by start date and by every date they are active (for multi-day range bars). */
export function groupEvents(events: EventView[]): { byDate: Record<string, EventView[]>; activeDates: Record<string, EventView[]> } {
  const byDate: Record<string, EventView[]> = {};
  const activeDates: Record<string, EventView[]> = {};
  for (const e of events) {
    if (!e.start_date) continue;
    (byDate[e.start_date] ??= []).push(e);
    const s = e.start_date;
    const en = e.end_date && e.end_date >= s ? e.end_date : s;
    // Cap at 45 days so a single long-running event can't paint a strip across months.
    const days = Math.min(45, Math.round((Date.parse(en) - Date.parse(s)) / 86_400_000) + 1);
    for (let i = 0; i < days; i++) {
      const d = new Date(Date.parse(s) + i * 86_400_000).toISOString().slice(0, 10);
      (activeDates[d] ??= []).push(e);
    }
  }
  // Most important first inside each day.
  const rank = (a: EventView, b: EventView) => (b.quality_score ?? 0) - (a.quality_score ?? 0) || b.source_count - a.source_count || a.title.localeCompare(b.title);
  for (const k of Object.keys(byDate)) byDate[k].sort(rank);
  for (const k of Object.keys(activeDates)) activeDates[k].sort(rank);
  return { byDate, activeDates };
}

const MAX_VISIBLE = 3;

/**
 * Per-month stats: number of events that END on each date (so the user can see when a day's
 * load is "ending today" vs. merely continuing), and the month's multi-day event count.
 */
function monthEndIndex(events: EventView[], monthPrefix: string): Record<string, number> {
  const ends: Record<string, number> = {};
  for (const e of events) {
    if (!e.end_date || e.end_date === e.start_date) continue;
    if (!e.end_date.startsWith(monthPrefix)) continue;
    ends[e.end_date] = (ends[e.end_date] ?? 0) + 1;
  }
  return ends;
}

export function CalendarMonth({
  year,
  month0,
  events,
  todayYmd,
}: {
  year: number;
  month0: number;
  events: EventView[];
  todayYmd: string;
}) {
  const total = daysInMonth(year, month0);
  const firstWd = weekdayIndex(year, month0, 1);
  const { byDate, activeDates } = groupEvents(events);
  const monthPrefix = `${year}-${String(month0 + 1).padStart(2, "0")}`;
  const now = new Date();
  const isCurrentMonth = now.getUTCFullYear() === year && now.getUTCMonth() === month0;
  const endsOn = monthEndIndex(events, monthPrefix);

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWd; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const monthTotal = events.filter((e) => e.start_date && e.start_date.startsWith(monthPrefix)).length;

  return (
    <section id={`${year}-${String(month0 + 1).padStart(2, "0")}`} className="scroll-mt-20 overflow-hidden rounded-card border border-line bg-surface" aria-label={`${year} 年 ${month0 + 1} 月`}>
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
        <h3 className="text-[16px] font-bold tracking-[-0.01em]">
          {year} 年 {month0 + 1} 月
        </h3>
        <span className="font-mono text-[12px] text-muted">{monthTotal} 场开始</span>
      </header>
      <div className="grid grid-cols-7 border-b border-line bg-paper/60 text-center font-mono text-[11px] text-faint">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1.5">{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((day, idx) => {
          if (day === null) return <div key={`e-${idx}`} className="min-h-[70px] border-b border-r border-line/50 bg-paper/40 last:border-r-0 sm:min-h-[112px]" aria-hidden />;
          const date = ymd(year, month0, day);
          const starting = byDate[date] ?? [];
          const active = activeDates[date] ?? [];
          // Range bars only for multi-day events that STARTED inside this month (first 2 days of each event
          // are capped so a long event doesn't become a month-long stripe: we draw a bar only while the
          // event is in its first 7 days and started this month).
          const continuing = active.filter((e) => e.start_date && e.start_date < date && e.start_date.startsWith(monthPrefix) && withinFirstWeek(e, date));
          const isToday = date === todayYmd;
          const isPast = date < todayYmd;
          const barCount = Math.min(2, continuing.length);
          const visible = starting.slice(0, MAX_VISIBLE - barCount);
          const extra = starting.length - visible.length;
          const hasAny = starting.length + continuing.length > 0;
          return (
            <div
              key={date}
              id={date}
              className={cn(
                "relative min-h-[70px] min-w-0 border-b border-r border-line/50 p-1 last:border-r-0 sm:min-h-[112px] sm:p-1.5",
                isPast && "bg-paper/40",
                isToday && "bg-accent-soft/40",
              )}
            >
              <div className="mb-1 flex items-center justify-between gap-1">
                <span
                  className={cn(
                    "inline-grid h-[22px] min-w-[22px] place-items-center rounded-full px-1 font-mono text-[12px]",
                    isToday ? "bg-accent font-bold text-white" : isPast ? "text-faint" : "font-semibold text-ink",
                  )}
                >
                  {day}
                </span>
                {active.length > 0 ? (
                  <span className="hidden items-center gap-1 font-mono text-[10px] text-faint sm:flex" title={`当天有 ${active.length} 场赛事进行中${endsOn[date] ? `，其中 ${endsOn[date]} 场当天结束` : ""}`}>
                    {endsOn[date] ? (
                      <span className="rounded bg-ink-soft px-1 font-semibold text-muted" title={`${endsOn[date]} 场当天结束`}>
                        ▸{endsOn[date]}
                      </span>
                    ) : null}
                    {active.length}
                  </span>
                ) : null}
                {active.length > 0 ? (
                  <span className="rounded bg-ink-soft px-1 font-mono text-[10px] font-semibold text-muted sm:hidden" title={`当天 ${active.length} 场进行中`}>
                    {active.length}
                  </span>
                ) : null}
              </div>
              <div className="min-w-0 space-y-0.5">
                {continuing.slice(0, 2).map((e) => (
                  <Link
                    key={`c-${e.id}`}
                    href={`/events/${e.slug}`}
                    title={`${e.title}（进行中）`}
                    className="block h-[6px] overflow-hidden rounded-full text-[9px] leading-[6px] text-transparent hover:text-white"
                    style={{ background: `${categoryLabel(e.categories[0] ?? "").color}55` }}
                  >
                    {e.title}
                  </Link>
                ))}
                {visible.map((e) => {
                  const cat = categoryLabel(e.categories[0] ?? "");
                  return (
                    <Link
                      key={e.id}
                      href={`/events/${e.slug}`}
                      title={`${e.title} · ${modeLabel(e.mode)}${e.prize_cny ? " · ¥" + e.prize_cny.toLocaleString("en-US") : ""}`}
                      className="flex w-full min-w-0 items-center gap-1 overflow-hidden rounded-[5px] border border-line bg-surface px-1 py-[3px] text-[11px] leading-tight transition-colors hover:border-ink"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: cat.color }} aria-hidden />
                      <span className="min-w-0 truncate">{e.title}</span>
                    </Link>
                  );
                })}
                {extra > 0 ? (
                  <Link
                    href={`/?from=${date}&to=${date}&sort=deadline`}
                    className="block truncate px-1 text-[10.5px] font-medium text-muted hover:text-accent"
                    title={`查看 ${date} 开始的全部 ${starting.length} 场赛事`}
                  >
                    +{extra} 场<span className="hidden sm:inline">，查看全部</span> →
                  </Link>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {isCurrentMonth ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[11px] text-faint">
          <span>· 色点 = 赛道方向</span>
          <span>· 短色条 = 当月开始、仍在进行的多日活动</span>
          <span>· 右上角大数字 = 当日进行中的赛事总数，▸N = 当日结束的多日活动数</span>
          <span>· 点「+N 场」看当天全部</span>
        </div>
      ) : null}
    </section>
  );
}

function withinFirstWeek(e: EventView, date: string): boolean {
  if (!e.start_date) return false;
  const days = Math.round((Date.parse(date) - Date.parse(e.start_date)) / 86_400_000);
  return days >= 1 && days <= 6;
}

/** Legend for the category dot colors on the calendar. */
export function CategoryLegend({ categories }: { categories: { slug: string; label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted">
      <span className="font-mono text-[11px] uppercase tracking-wider text-faint">赛道</span>
      {categories.map((c) => (
        <span key={c.slug} className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ background: c.color }} aria-hidden />
          {c.label}
        </span>
      ))}
    </div>
  );
}

import Link from "next/link";
import type { EventView } from "@/lib/types";
import { categoryLabel } from "@/lib/taxonomy";
import { Cover } from "./Cover";
import { FavoriteButton } from "./FavoriteButton";
import { cn, deadlineHint, feeLabel, formatCny, formatDateRangeZh, formatPrize, hostOf, modeLabel, statusLabel } from "@/lib/format";

const STATUS_STYLE: Record<string, { chip: string; dot: string }> = {
  closing_soon: { chip: "bg-accent-soft text-accent", dot: "bg-accent animate-pulse" },
  open: { chip: "bg-green-soft text-green", dot: "bg-green" },
  upcoming: { chip: "bg-blue-soft text-blue", dot: "bg-blue" },
  ongoing: { chip: "bg-amber-soft text-amber", dot: "bg-amber" },
  closed: { chip: "bg-ink-soft text-muted", dot: "bg-faint" },
  ended: { chip: "bg-ink-soft text-muted", dot: "bg-faint" },
  unknown: { chip: "bg-ink-soft text-muted", dot: "bg-faint" },
};

export function StatusChip({ status, daysLeft, size = "md", granular = false }: { status: string; daysLeft: number | null; size?: "sm" | "md"; granular?: boolean }) {
  const st = STATUS_STYLE[status] ?? STATUS_STYLE.unknown;
  let text = statusLabel(status);
  if (status === "closing_soon" && daysLeft !== null) text = daysLeft <= 0 ? "今天截止" : `${daysLeft} 天后截止`;
  else if (status === "open" && daysLeft !== null && (granular || daysLeft <= 14)) text = `${daysLeft} 天后截止`;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold whitespace-nowrap",
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-[12px]",
        st.chip,
      )}
      data-status={status}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", st.dot)} aria-hidden />
      {text}
    </span>
  );
}

export function ModeTag({ mode }: { mode: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-muted">
      {mode === "online" ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9" /></svg>
      ) : mode === "offline" ? (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.2" /></svg>
      ) : (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M12 3v18M12 3l6 3v6l-6-3M12 21l-6-3v-6l6 3" /></svg>
      )}
      {modeLabel(mode)}
    </span>
  );
}

export function CategoryDots({ slugs, max = 2 }: { slugs: string[]; max?: number }) {
  const shown = slugs.slice(0, max);
  const rest = slugs.length - shown.length;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {shown.map((s) => {
        const c = categoryLabel(s);
        return (
          <span
            key={s}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-paper px-1.5 py-0.5 text-[11.5px] font-medium text-ink/85"
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.color }} aria-hidden />
            {c.zh}
          </span>
        );
      })}
      {rest > 0 ? <span className="text-[11.5px] text-faint">+{rest}</span> : null}
    </span>
  );
}

export function EventCard({ e, featured = false, granular = false }: { e: EventView; featured?: boolean; granular?: boolean }) {
  const host = hostOf(e.official_url ?? e.apply_url);
  const dateText = formatDateRangeZh(e.start_date, e.end_date);
  const hint = deadlineHint(e.days_left, e.status);
  const prize = e.prize_cny && e.prize_cny > 0 ? formatPrize(e.prize_cny) : null;
  const fee = feeLabel(e);
  const place = e.mode === "online" ? "线上" : e.city || e.country || null;
  const isZh = e.locale === "zh";

  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-card border border-line bg-surface transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card-hover",
        featured && "md:col-span-2 md:flex-row",
      )}
      data-event-id={e.id}
    >
      <Link href={`/events/${e.slug}`} className="absolute inset-0 z-10" aria-label={e.title} />
      <FavoriteButton eventId={e.id} variant="icon" className="absolute right-2.5 top-2.5 z-20" />

      <Cover
        src={e.cover_image}
        seed={e.categories[0] ?? e.title}
        label={e.organizer ?? e.categories[0] ?? "HD"}
        className={cn("shrink-0", featured ? "h-40 md:h-auto md:w-[44%]" : "h-[116px]")}
        size={featured ? "lg" : "md"}
      />

      <div className={cn("flex flex-1 flex-col gap-2.5 p-4", featured && "md:justify-center md:p-6")}>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusChip status={e.status} daysLeft={e.days_left} granular={granular} />
          <ModeTag mode={e.mode} />
          <CategoryDots slugs={e.categories} max={featured ? 3 : 1} />
        </div>

        <h3 className={cn("font-bold leading-[1.3] tracking-[-0.01em] text-ink line-clamp-2", featured ? "text-[21px] sm:text-[24px]" : "text-[15.5px]")}>
          {e.title}
        </h3>

        {featured && e.summary ? <p className="line-clamp-2 max-w-xl text-[13.5px] leading-relaxed text-muted">{e.summary}</p> : null}

        <div className={cn("mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted", featured && "mt-1")}>
          <span className="inline-flex items-center gap-1 font-medium text-ink/80">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            {dateText}
          </span>
          {place ? (
            <span className="inline-flex items-center gap-1">
              <span className="text-faint" aria-hidden>·</span>
              {place}
            </span>
          ) : null}
          {prize ? (
            <span className="inline-flex items-center gap-1 font-mono text-[12px] font-semibold text-ink">
              <span className="text-faint" aria-hidden>·</span>
              ¥{prize}
            </span>
          ) : null}
          {fee.kind !== "unknown" ? (
            <span className={cn("inline-flex items-center gap-1 text-[12px] font-medium", fee.kind === "free" ? "text-green" : "text-amber")}>
              <span className="text-faint" aria-hidden>·</span>
              {fee.kind === "free" ? "免费" : `报名费 ${fee.text}`}
            </span>
          ) : null}
        </div>

        {hint && !featured && !(granular && e.days_left !== null) ? (
          <div className={cn("text-[12px] font-medium", e.status === "closing_soon" ? "text-accent" : "text-muted")}>{hint}</div>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-[11.5px] text-faint">
          <span className="truncate">{e.organizer ?? "主办方未注明"}</span>
          <span className="flex shrink-0 items-center gap-1.5 font-mono">
            {e.source_count > 1 ? (
              <span className="rounded bg-green-soft px-1.5 py-px font-semibold text-green" title={`${e.source_count} 个来源交叉印证`}>
                {e.source_count} 源
              </span>
            ) : null}
            {host ? <span className="max-w-[110px] truncate">{host}</span> : isZh ? <span>中文</span> : null}
          </span>
        </div>
      </div>
    </article>
  );
}

/** Compact row used on the detail page for related events and on the calendar list. */
export function EventRowMini({ e }: { e: EventView }) {
  return (
    <div className="group relative flex min-w-0 items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 transition-colors hover:border-line-strong">
      <Link
        href={`/events/${e.slug}`}
        className="group absolute inset-0 z-10 rounded-xl"
        aria-label={e.title}
      />
      <div className="w-11 shrink-0 text-center">
        <div className="font-mono text-[11px] uppercase text-faint">{e.start_date ? monthShort(e.start_date) : "TBA"}</div>
        <div className="font-mono text-[19px] font-bold leading-tight">{e.start_date ? Number(e.start_date.slice(8, 10)) : "—"}</div>
      </div>
      <div className="pointer-events-none min-w-0 flex-1">
        <div className="truncate text-[14px] font-semibold group-hover:text-accent">{e.title}</div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-[12px] text-muted">
          <span className="shrink-0">{modeLabel(e.mode)}</span>
          {e.mode !== "online" && (e.city || e.country) ? <span className="shrink-0">· {e.city || e.country}</span> : null}
          {e.prize_cny && e.prize_cny > 0 ? <span className="shrink-0 font-mono">· ¥{formatCny(e.prize_cny)}</span> : null}
        </div>
      </div>
      <FavoriteButton eventId={e.id} variant="icon" className="relative z-20 shrink-0" />
      <StatusChip status={e.status} daysLeft={e.days_left} size="sm" />
    </div>
  );
}

function monthShort(ymd: string): string {
  const m = Number(ymd.slice(5, 7));
  return ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][m - 1] ?? "";
}

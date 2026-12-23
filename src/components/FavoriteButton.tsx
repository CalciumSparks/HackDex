"use client";

import { usePrefs, toggleFavorite, dismiss } from "@/lib/localStore";
import { cn } from "@/lib/format";

/**
 * Heart toggle persisted to localStorage.
 *  - variant="icon": round floating button (top-right of event cards)
 *  - variant="chip": pill with label (detail page header / list rows)
 *
 * Works inside a card `<Link>` overlay: the click is prevented from navigating.
 */
export function FavoriteButton({
  eventId,
  variant = "icon",
  className,
  stopPropagation: stopProp = true,
  withLabel = false,
}: {
  eventId: number;
  variant?: "icon" | "chip";
  className?: string;
  /** Prevent the surrounding link/card from navigating (default true). */
  stopPropagation?: boolean;
  /** For variant="icon": include a visually hidden label only; chip always shows text. */
  withLabel?: boolean;
}) {
  const { favorites, ready } = usePrefs();
  // Render the default (un-favorited) state until hydrated to avoid SSR mismatch.
  const active = ready && favorites.includes(eventId);

  function onClick(e: React.MouseEvent<HTMLButtonElement>) {
    if (stopProp) {
      e.preventDefault();
      e.stopPropagation();
    }
    toggleFavorite(eventId);
  }

  const heart = (
    <svg
      width={variant === "icon" ? 15 : 14}
      height={variant === "icon" ? 15 : 14}
      viewBox="0 0 24 24"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("shrink-0 transition-transform", active && "scale-110")}
    >
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />
    </svg>
  );

  if (variant === "chip") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={active ? "取消收藏" : "收藏"}
        title={active ? "取消收藏" : "收藏"}
        className={cn(
          "inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition-colors",
          active
            ? "border-accent bg-accent-soft text-accent hover:border-accent"
            : "border-line bg-surface text-ink hover:border-ink",
          className,
        )}
        data-favorite={active ? "1" : "0"}
      >
        {heart}
        {active ? "已收藏" : "收藏"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={active ? "取消收藏" : "收藏"}
      title={active ? "取消收藏" : "收藏"}
      className={cn(
        "grid h-8 w-8 place-items-center rounded-full border backdrop-blur-sm transition-colors",
        active
          ? "border-accent/40 bg-accent-soft/95 text-accent shadow-sm"
          : "border-line/80 bg-surface/90 text-muted hover:border-ink hover:text-ink",
        className,
      )}
      data-favorite={active ? "1" : "0"}
    >
      {heart}
      {withLabel ? <span className="sr-only">{active ? "已收藏" : "收藏"}</span> : null}
    </button>
  );
}

/** Small inline "不感兴趣" affordance for cards/lists; hides the event from recommendations. */
export function DismissButton({
  eventId,
  className,
  label = "不感兴趣",
}: {
  eventId: number;
  className?: string;
  label?: string;
}) {
  function onClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    dismiss(eventId);
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-faint transition-colors hover:bg-ink-soft hover:text-ink",
        className,
      )}
      aria-label={label}
      title={label}
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
        <path d="M5 5l14 14M19 5 5 19" />
      </svg>
      {label}
    </button>
  );
}

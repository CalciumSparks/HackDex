import { fallbackGradient } from "@/lib/format";

/**
 * Cover strip for an event card. Uses the hotlinked source thumbnail when available
 * and falls back to a deterministic gradient + monogram when the image fails to load
 * or the event has no cover.
 */
export function Cover({
  src,
  seed,
  label,
  className = "",
  size = "md",
}: {
  src: string | null;
  seed: string;
  /** Short text shown on the fallback (usually organizer or category initial). */
  label: string;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const g = fallbackGradient(seed);
  const mono = label.trim().slice(0, 2).toUpperCase() || "HD";
  const fontSize = size === "lg" ? "text-[64px]" : size === "sm" ? "text-[28px]" : "text-[44px]";
  return (
    <div
      className={`relative isolate overflow-hidden ${className}`}
      style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
    >
      <div className="absolute inset-0 grid-dots opacity-50" aria-hidden />
      <span
        aria-hidden
        className={`absolute -bottom-2 right-2 select-none font-mono font-bold tracking-tighter text-ink/15 ${fontSize}`}
      >
        {mono}
      </span>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
    </div>
  );
}

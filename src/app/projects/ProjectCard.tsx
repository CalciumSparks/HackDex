import Link from "next/link";
import type { ProjectView } from "@/lib/community";
import { Cover } from "@/components/Cover";
import { hostOf } from "@/lib/format";

/** Presentational project card (safe in both server and client components). */
export function ProjectCard({ project: p, compact = false }: { project: ProjectView; compact?: boolean }) {
  const hasLinks = Boolean(p.repo_url || p.demo_url);
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface transition-shadow hover:shadow-[var(--shadow-card-hover)]">
      <Link href={`/projects/${p.id}`} className="block" aria-label={p.title}>
        <Cover
          src={p.cover_image}
          seed={`project:${p.id}:${p.title}`}
          label={(p.team_name || p.title).slice(0, 2)}
          className={compact ? "h-[104px] w-full" : "h-[136px] w-full"}
          size="sm"
        />
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {p.event_slug && p.event_title ? (
            <Link
              href={`/events/${p.event_slug}/projects`}
              className="max-w-full truncate rounded-md bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-accent hover:underline"
            >
              {p.event_title}
            </Link>
          ) : (
            <span className="rounded-md bg-ink-soft px-2 py-0.5 text-[11.5px] font-medium text-muted">未关联赛事</span>
          )}
        </div>
        <h3 className="mt-2 text-[15.5px] font-bold leading-snug tracking-[-0.01em]">
          <Link href={`/projects/${p.id}`} className="hover:text-accent hover:underline">
            {p.title}
          </Link>
        </h3>
        <p className="mt-1 text-[12.5px] text-muted">
          {p.team_name ? <span className="font-semibold text-ink/85">{p.team_name}</span> : null}
          {p.team_name && p.members ? <span className="mx-1.5 text-faint" aria-hidden>·</span> : null}
          {p.members ? <span className="line-clamp-1">{p.members}</span> : null}
        </p>
        {p.summary ? <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted">{p.summary}</p> : null}
        {p.tags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {p.tags.slice(0, compact ? 3 : 5).map((t) => (
              <Link
                key={t}
                href={`/projects?tag=${encodeURIComponent(t)}`}
                className="rounded-full border border-line bg-paper px-2 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-ink hover:text-ink"
              >
                #{t}
              </Link>
            ))}
            {p.tags.length > (compact ? 3 : 5) ? (
              <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[11px] text-faint">+{p.tags.length - (compact ? 3 : 5)}</span>
            ) : null}
          </div>
        ) : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <Link href={`/projects/${p.id}`} className="text-[12.5px] font-semibold text-accent hover:underline">
            查看作品 →
          </Link>
          {hasLinks ? (
            <span className="flex items-center gap-2 font-mono text-[11px] text-faint">
              {p.demo_url ? <span title="有 Demo">Demo</span> : null}
              {p.repo_url ? <span title={`代码仓库：${hostOf(p.repo_url)}`}>{hostOf(p.repo_url) || "Repo"}</span> : null}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

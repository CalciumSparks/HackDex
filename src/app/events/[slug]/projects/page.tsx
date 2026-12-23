import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { getEventBySlug, resolveMergedSlug } from "@/lib/search";
import { listLiveEventsForPicker, listProjects } from "@/lib/community";
import { sessionUserFromCookies } from "@/lib/session";
import { formatDateRangeZh, modeLabel } from "@/lib/format";
import { StatusChip } from "@/components/EventCard";
import { ProjectCard } from "../../../projects/ProjectCard";
import { ProjectForm } from "../../../projects/ProjectForm";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const ev = getEventBySlug(getDb(), slug);
  if (!ev || ev.merged_into || !ev.is_active) return { title: "赛事不存在" };
  const title = `作品展示 · ${ev.title} · 黑客松项目集`;
  const desc = `「${ev.title}」的参赛作品展示：浏览团队提交的项目简介、代码仓库与 Demo，或提交你自己的作品。`;
  return {
    title,
    description: desc.slice(0, 160),
    alternates: { canonical: `/events/${ev.slug}/projects` },
    openGraph: { title, description: desc.slice(0, 200) },
  };
}

export default async function EventProjectsPage({ params }: Props) {
  const { slug } = await params;
  const db = getDb();
  const ev = getEventBySlug(db, slug);
  if (!ev) {
    const target = resolveMergedSlug(db, slug);
    if (target) permanentRedirect(`/events/${target}/projects`);
    notFound();
  }
  if (ev.merged_into || !ev.is_active) notFound();

  const user = await sessionUserFromCookies();
  const currentUser = user ? { id: user.id, display_name: user.display_name, handle: user.handle } : null;
  const projects = listProjects(db, { eventId: ev.id, limit: 60 });
  // The event may be older than the picker window; keep it selectable in the form.
  const pickerEvents = listLiveEventsForPicker(db, 80);
  const events = pickerEvents.some((e) => e.id === ev.id)
    ? pickerEvents
    : [{ id: ev.id, slug: ev.slug, title: ev.title, start_date: ev.start_date }, ...pickerEvents];

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        <Link href="/projects" className="hover:text-ink">作品展示</Link>
        <span aria-hidden>/</span>
        <span className="truncate text-muted">{ev.title}</span>
      </nav>

      {/* Event header card */}
      <header className="mt-4 rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">SHOWCASE</span>
          <StatusChip status={ev.status} daysLeft={ev.days_left} size="sm" granular />
          <span className="inline-flex items-center rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-muted">
            {modeLabel(ev.mode)}
          </span>
          <span className="font-mono text-[11.5px] text-faint">{formatDateRangeZh(ev.start_date, ev.end_date)}</span>
          {ev.city ? <span className="text-[12px] text-muted">{ev.city}</span> : null}
        </div>
        <h1 className="mt-3 text-[22px] font-bold leading-snug tracking-[-0.02em] sm:text-[26px]">
          <Link href={`/events/${ev.slug}`} className="hover:text-accent hover:underline">
            {ev.title}
          </Link>
        </h1>
        {ev.summary ? <p className="mt-2 line-clamp-2 max-w-3xl text-[13.5px] leading-relaxed text-muted">{ev.summary}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href={`/events/${ev.slug}`}
            className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink"
          >
            ← 赛事详情
          </Link>
          <Link
            href={`/events/${ev.slug}/team`}
            className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink"
          >
            该赛事的找队友
          </Link>
          <span className="ml-auto font-mono text-[11.5px] text-faint">{projects.length} 个作品</span>
        </div>
      </header>

      <div className="mt-6 grid gap-6 pb-12 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0" aria-label="该赛事的作品">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">{ev.title} · 作品展示</h2>
          {projects.length === 0 ? (
            <div className="mt-4 rounded-card border border-dashed border-line-strong bg-surface/60 p-8 text-center">
              <p className="text-[15px] font-semibold text-ink">这场赛事还没有作品</p>
              <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">
                {currentUser
                  ? "完成了项目？用右侧的表单提交你的作品——仓库、Demo、截图和简介都可以填，发布后会关联到你的账号。"
                  : "完成了项目？用右侧的表单提交你的作品——仓库、Demo、截图和简介都可以填，登录后发布还能在「我的作品」中管理。"}
              </p>
            </div>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {projects.map((p) => (
                <li key={p.id} className="min-w-0">
                  <ProjectCard project={p} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside>
          <div className="lg:sticky lg:top-20">
            <ProjectForm events={events} defaultEventId={ev.id} defaultEventTitle={ev.title} currentUser={currentUser} loginNext={`/events/${ev.slug}/projects`} />
          </div>
        </aside>
      </div>
    </div>
  );
}

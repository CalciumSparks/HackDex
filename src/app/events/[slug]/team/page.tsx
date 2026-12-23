import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { getEventBySlug, resolveMergedSlug } from "@/lib/search";
import { listTeamPosts } from "@/lib/community";
import { sessionUserFromCookies } from "@/lib/session";
import { isAdmin } from "@/lib/auth";
import { formatDateRangeZh, formatDateZh, modeLabel } from "@/lib/format";
import { StatusChip } from "@/components/EventCard";
import { TeamBoard } from "../../../teams/TeamBoard";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const ev = getEventBySlug(getDb(), slug);
  if (!ev || ev.merged_into || !ev.is_active) return { title: "赛事不存在" };
  const title = `找队友 · ${ev.title} · 黑客松组队帖`;
  const desc = `在「${ev.title}」找队友：看看其他参赛者会什么、想找什么样的搭档，或发布你自己的组队帖。免费公开，赛事结束后自动过期。`;
  return {
    title,
    description: desc.slice(0, 160),
    alternates: { canonical: `/events/${ev.slug}/team` },
    openGraph: { title, description: desc.slice(0, 200) },
  };
}

export default async function EventTeamPage({ params }: Props) {
  const { slug } = await params;
  const db = getDb();
  const ev = getEventBySlug(db, slug);
  if (!ev) {
    const target = resolveMergedSlug(db, slug);
    if (target) permanentRedirect(`/events/${target}/team`);
    notFound();
  }
  if (ev.merged_into || !ev.is_active) notFound();

  const user = await sessionUserFromCookies();
  const currentUser = user ? { id: user.id, display_name: user.display_name, handle: user.handle, isAdmin: isAdmin(user) } : null;
  const allPosts = listTeamPosts(db, { eventId: ev.id, limit: 100, includeClosed: currentUser !== null });
  const posts = currentUser
    ? allPosts.filter((p) => p.status === "open" || p.user_id === currentUser.id || currentUser.isAdmin)
    : allPosts;
  const dateText = formatDateRangeZh(ev.start_date, ev.end_date);
  const endRef = ev.end_date ?? ev.start_date;
  const ended = !!endRef && endRef.slice(0, 10) < new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        <Link href="/teams" className="hover:text-ink">找队友</Link>
        <span aria-hidden>/</span>
        <span className="truncate text-muted">{ev.title}</span>
      </nav>

      {/* Event header card */}
      <header className="mt-4 rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">TEAM UP</span>
          <StatusChip status={ev.status} daysLeft={ev.days_left} size="sm" granular />
          <span className="inline-flex items-center rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-muted">
            {modeLabel(ev.mode)}
          </span>
          <span className="font-mono text-[11.5px] text-faint">{dateText}</span>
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
            href={`/events/${ev.slug}/projects`}
            className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink"
          >
            该赛事的作品展示
          </Link>
          {ev.reg_deadline ? (
            <span className="ml-auto font-mono text-[11.5px] text-faint">
              报名截止 {formatDateZh(ev.reg_deadline.slice(0, 10))}
            </span>
          ) : null}
        </div>
      </header>

      <section className="mt-6 pb-12">
        {ended ? (
          <div className="rounded-card border border-line bg-surface p-5">
            <p className="text-[14px] font-semibold text-ink">这场赛事已经结束，组队帖已停止展示与发布。</p>
            <p className="mt-1 text-[13px] text-muted">
              可以看看它的{" "}
              <Link href={`/events/${ev.slug}/projects`} className="font-semibold text-accent hover:underline">
                作品展示
              </Link>
              ，或者去 <Link href="/teams" className="font-semibold text-accent hover:underline">找队友</Link> 看看还有哪些赛事在组队。
            </p>
          </div>
        ) : (
          <TeamBoard eventId={ev.id} eventSlug={ev.slug} initialPosts={posts} showEventLink={false} heading={`${ev.title} · 正在找队友`} currentUser={currentUser} />
        )}
      </section>
    </div>
  );
}

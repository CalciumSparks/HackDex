import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { eventsWithOpenTeamPosts, listLiveEventsForPicker, listTeamPosts } from "@/lib/community";
import { formatDateRangeZh } from "@/lib/format";
import { sessionUserFromCookies } from "@/lib/session";
import { isAdmin } from "@/lib/auth";
import { TeamBoard, EventPicker } from "./TeamBoard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "找队友 · 黑客松组队帖",
  description:
    "HackDex 黑客松组队帖：按赛事浏览正在找队友的参赛者，发布你的技能、想找的角色与联系方式，免注册免费。",
  alternates: { canonical: "/teams" },
};

export default async function TeamsHubPage() {
  const db = getDb();
  const user = await sessionUserFromCookies();
  const currentUser = user ? { id: user.id, display_name: user.display_name, handle: user.handle, isAdmin: isAdmin(user) } : null;
  // Signed-in users also see their own closed posts so they can reopen / delete them.
  const allPosts = listTeamPosts(db, { limit: 60, includeClosed: currentUser !== null });
  // Signed-in users also see their own closed/hidden posts so they can reopen or delete them.
  const posts = currentUser
    ? allPosts.filter((p) => p.status === "open" || p.user_id === currentUser.id || currentUser.isAdmin)
    : allPosts;
  const events = listLiveEventsForPicker(db, 80);
  const grouped = eventsWithOpenTeamPosts(db, 40);
  const counts = grouped.map((g) => ({ id: g.id, count: g.post_count }));
  const maxCount = Math.max(1, ...grouped.map((g) => g.post_count));

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-8">
        <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
          <Link href="/" className="hover:text-ink">发现</Link>
          <span aria-hidden>/</span>
          <span className="text-muted">找队友</span>
        </nav>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">TEAM UP</span>
          <span className="font-mono text-[11px] text-faint">{posts.length} 条开放组队帖 · {grouped.length} 场赛事</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">找队友 · 黑客松组队帖</h1>
        <p className="mt-3 max-w-3xl text-[14.5px] leading-relaxed text-muted">
          一个人报名也能找到搭档。下面是<strong className="font-semibold text-ink">正在找队友</strong>的参赛者，按赛事分组；
          也可以直接发布你的组队帖，或进入某场赛事的专属组队页。帖子免费公开，赛事结束后自动过期。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/projects" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">作品展示</Link>
          <Link href="/?status=open&sort=deadline" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">找可报名的赛事</Link>
          {currentUser ? (
            <Link href="/account" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">
              我的组队帖 · @{currentUser.handle}
            </Link>
          ) : (
            <Link href="/login?next=%2Fteams" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">
              登录以管理我的组队帖
            </Link>
          )}
        </div>
      </header>

      {/* Grouped events with open posts */}
      {grouped.length > 0 ? (
        <section className="mt-6" aria-label="有组队帖的赛事">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">正在组队的赛事</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {grouped.map((g) => (
              <li key={g.id} className="rounded-card border border-line bg-surface p-4 transition-shadow hover:shadow-[var(--shadow-card-hover)]">
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-full bg-green-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-green">{g.post_count} 条组队帖</span>
                  <span className="font-mono text-[11px] text-faint">{formatDateRangeZh(g.start_date, g.end_date)}</span>
                </div>
                <Link href={`/events/${g.slug}/team`} className="mt-2 block text-[14.5px] font-semibold leading-snug text-ink hover:text-accent hover:underline">
                  {g.title}
                </Link>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-ink-soft" aria-hidden>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(8, Math.round((g.post_count / maxCount) * 100))}%` }} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-[12.5px]">
                  <Link href={`/events/${g.slug}/team`} className="font-semibold text-accent hover:underline">进入组队页 →</Link>
                  <Link href={`/events/${g.slug}`} className="text-faint hover:text-ink">赛事详情</Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Event search-select */}
      <section className="mt-6" aria-label="选择赛事">
        <EventPicker events={events} teamsWithPosts={counts} />
      </section>

      {/* Board: recent posts across events + post form */}
      <section className="mt-8 pb-12">
        <TeamBoard events={events} initialPosts={posts} showEventLink heading="最新组队帖（全部赛事）" currentUser={currentUser} />
      </section>
    </div>
  );
}

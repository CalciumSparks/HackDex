import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { eventsWithProjects, listLiveEventsForPicker, listProjectTags, listProjects } from "@/lib/community";
import { sessionUserFromCookies } from "@/lib/session";
import { ProjectCard } from "./ProjectCard";
import { ProjectForm } from "./ProjectForm";
import { cn } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "作品展示 · 黑客松项目集",
  description:
    "HackDex 作品展示：浏览黑客松参赛团队提交的项目，按赛事、标签筛选，附代码仓库、Demo 与简介；也可以提交你自己的作品。",
  alternates: { canonical: "/projects" },
};

interface Props {
  searchParams: Promise<{ tag?: string | string[]; event?: string | string[] }>;
}

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] ?? "" : v ?? "").trim();
}

export default async function ProjectsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const tagRaw = one(sp.tag).replace(/^#+/, "").toLowerCase().slice(0, 60);
  const eventSlugRaw = one(sp.event).slice(0, 120);

  const db = getDb();
  let eventFilter: { id: number; slug: string; title: string } | null = null;
  if (eventSlugRaw) {
    const ev = db.prepare("SELECT id, slug, title FROM events WHERE slug = ? AND is_active = 1 AND merged_into IS NULL").get(eventSlugRaw) as
      | { id: number; slug: string; title: string }
      | undefined;
    if (ev) eventFilter = ev;
  }

  const user = await sessionUserFromCookies();
  const currentUser = user ? { id: user.id, display_name: user.display_name, handle: user.handle } : null;
  const projects = listProjects(db, { tag: tagRaw || null, eventId: eventFilter?.id ?? null, limit: 60 });
  const tags = listProjectTags(db, 24);
  const events = listLiveEventsForPicker(db, 80);
  const projectEvents = eventsWithProjects(db, 12);
  const totalPublished = (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE status = 'published'").get() as { n: number }).n;

  const tagActive = (t: string): boolean => tagRaw === t.toLowerCase();
  const buildHref = (next: { tag?: string; event?: string }): string => {
    const qs = new URLSearchParams();
    const nextTag = next.tag !== undefined ? next.tag : tagRaw;
    const nextEvent = next.event !== undefined ? next.event : (eventFilter?.slug ?? "");
    if (nextTag) qs.set("tag", nextTag);
    if (nextEvent) qs.set("event", nextEvent);
    const s = qs.toString();
    return s ? `/projects?${s}` : "/projects";
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-8">
        <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
          <Link href="/" className="hover:text-ink">发现</Link>
          <span aria-hidden>/</span>
          <span className="text-muted">作品展示</span>
        </nav>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">SHOWCASE</span>
          <span className="font-mono text-[11px] text-faint">{totalPublished} 个作品</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">作品展示 · 黑客松项目集</h1>
        <p className="mt-3 max-w-3xl text-[14.5px] leading-relaxed text-muted">
          参赛团队提交的<strong className="font-semibold text-ink">黑客松作品</strong>：点开看简介、代码仓库与 Demo，按标签或赛事筛选找灵感。
          做完项目也可以直接提交到这里——免注册，发布后返回一枚 <code className="font-mono text-[12px]">owner_token</code> 用于日后编辑或删除。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/teams" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">找队友</Link>
          <Link href="/?status=open&sort=deadline" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">找可报名的赛事</Link>
          {currentUser ? (
            <Link href="/account" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">
              我的作品 · @{currentUser.handle}
            </Link>
          ) : null}
        </div>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Gallery */}
        <section className="min-w-0 pb-12" aria-label="作品列表">
          {/* Active filters */}
          {tagRaw || eventFilter ? (
            <div className="flex flex-wrap items-center gap-2 rounded-card border border-line bg-surface px-4 py-3 text-[13px]">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">筛选</span>
              {eventFilter ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 font-semibold text-accent">
                  <span className="max-w-[220px] truncate">赛事：{eventFilter.title}</span>
                  <Link href={buildHref({ event: "" })} aria-label="清除赛事筛选" className="rounded-full px-1 hover:bg-accent hover:text-white">×</Link>
                </span>
              ) : null}
              {tagRaw ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-soft px-2.5 py-1 font-mono font-semibold text-ink">
                  #{tagRaw}
                  <Link href={buildHref({ tag: "" })} aria-label="清除标签筛选" className="rounded-full px-1 hover:bg-ink hover:text-white">×</Link>
                </span>
              ) : null}
              <Link href="/projects" className="ml-auto text-[12.5px] font-semibold text-faint hover:text-ink">清除全部</Link>
            </div>
          ) : null}

          {/* Tag chips */}
          {tags.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center gap-1.5" aria-label="按标签筛选">
              <Link
                href={buildHref({ tag: "" })}
                className={cn(
                  "rounded-full border px-3 py-1 text-[12.5px] font-semibold transition-colors",
                  !tagRaw ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink",
                )}
              >
                全部
              </Link>
              {tags.map((t) => (
                <Link
                  key={t.tag}
                  href={tagActive(t.tag) ? buildHref({ tag: "" }) : buildHref({ tag: t.tag })}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1 font-mono text-[12px] transition-colors",
                    tagActive(t.tag) ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-ink hover:text-ink",
                  )}
                >
                  #{t.tag}
                  <span className={cn("text-[10.5px]", tagActive(t.tag) ? "text-white/70" : "text-faint")}>{t.count}</span>
                </Link>
              ))}
            </div>
          ) : null}

          {/* Event chips */}
          {projectEvents.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="按赛事筛选">
              <span className="mr-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">赛事</span>
              {projectEvents.map((e) => {
                const active = eventFilter?.slug === e.slug;
                return (
                  <Link
                    key={e.slug}
                    href={active ? buildHref({ event: "" }) : buildHref({ event: e.slug })}
                    className={cn(
                      "max-w-[260px] truncate rounded-full border px-3 py-1 text-[12.5px] transition-colors",
                      active ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-surface text-muted hover:border-ink hover:text-ink",
                    )}
                  >
                    {e.title} <span className="font-mono text-[11px] text-faint">{e.count}</span>
                  </Link>
                );
              })}
            </div>
          ) : null}

          {/* Grid */}
          {projects.length === 0 ? (
            <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 p-8 text-center">
              <p className="text-[15px] font-semibold text-ink">
                {tagRaw || eventFilter ? "没有符合筛选条件的作品" : "还没有作品发布"}
              </p>
              <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted">
                {tagRaw || eventFilter ? "试试清除筛选，或者由你来提交第一个作品。" : "做完黑客松项目后，用右侧表单提交你的作品——附上仓库、Demo 和简介，让更多人看到。"}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {tagRaw || eventFilter ? (
                  <Link href="/projects" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">
                    清除筛选
                  </Link>
                ) : null}
                <a href="#submit" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-accent">
                  提交作品
                </a>
              </div>
            </div>
          ) : (
            <ul className="mt-5 grid gap-4 sm:grid-cols-2">
              {projects.map((p) => (
                <li key={p.id} className="min-w-0">
                  <ProjectCard project={p} />
                </li>
              ))}
            </ul>
          )}
          {projects.length >= 60 ? (
            <p className="mt-4 text-center text-[12px] text-faint">仅显示最近 60 个作品，可用标签或赛事筛选缩小范围。</p>
          ) : null}
        </section>

        {/* Submit form */}
        <aside className="pb-12" id="submit">
          <div className="lg:sticky lg:top-20">
            <ProjectForm events={events} currentUser={currentUser} />
          </div>
        </aside>
      </div>
    </div>
  );
}

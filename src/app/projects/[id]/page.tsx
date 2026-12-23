import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { getProject, listProjects } from "@/lib/community";
import { isAdmin } from "@/lib/auth";
import { sessionUserFromCookies } from "@/lib/session";
import { listComments } from "@/lib/posts";
import { Cover } from "@/components/Cover";
import { Comments } from "@/components/Comments";
import { ReportButton } from "@/components/ReportButton";
import { formatBeijing, hostOf } from "@/lib/format";
import { ProjectCard } from "../ProjectCard";
import { ProjectActions } from "./ProjectActions";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: raw } = await params;
  const id = parseId(raw);
  const p = id ? getProject(getDb(), id) : null;
  if (!p) return { title: "作品不存在" };
  const title = `${p.title} · 作品展示`;
  const desc = p.summary || `${p.team_name ? `${p.team_name} 提交的` : ""}黑客松作品${p.event_title ? `，来自「${p.event_title}」` : ""}。查看项目简介、代码仓库与 Demo。`;
  return {
    title,
    description: desc.slice(0, 160),
    alternates: { canonical: `/projects/${p.id}` },
    openGraph: {
      title: `${p.title} · HackDex`,
      description: desc.slice(0, 200),
      images: p.cover_image && /^https?:\/\//i.test(p.cover_image) ? [p.cover_image] : undefined,
    },
  };
}

export default async function ProjectDetailPage({ params }: Props) {
  const { id: raw } = await params;
  const id = parseId(raw);
  if (!id) notFound();
  const db = getDb();
  const p = getProject(db, id);
  if (!p) notFound();

  const user = await sessionUserFromCookies();
  const currentUser = user ? { id: user.id, display_name: user.display_name, handle: user.handle, isAdmin: isAdmin(user) } : null;
  const isOwner = Boolean(currentUser && p.user_id !== null && p.user_id === currentUser.id);
  const canManage = Boolean(currentUser && (currentUser.isAdmin || isOwner));
  // Hidden projects are only visible to their owner and admins.
  if (p.status === "hidden" && !canManage) notFound();
  // Comments are published-only for everyone; admins also see hidden ones with their state.
  const commentItems = listComments(db, "project", p.id, Boolean(currentUser?.isAdmin));

  const related = p.event_id
    ? listProjects(db, { eventId: p.event_id, limit: 5 }).filter((x) => x.id !== p.id).slice(0, 4)
    : listProjects(db, { limit: 6 }).filter((x) => x.id !== p.id && x.tags.some((t) => p.tags.includes(t))).slice(0, 3);

  const links: { label: string; url: string; primary: boolean }[] = [];
  if (p.demo_url) links.push({ label: "打开 Demo", url: p.demo_url, primary: true });
  if (p.repo_url) links.push({ label: "查看代码仓库", url: p.repo_url, primary: false });

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        <Link href="/projects" className="hover:text-ink">作品展示</Link>
        <span aria-hidden>/</span>
        <span className="truncate text-muted">{p.title}</span>
      </nav>

      <article className="mt-4 pb-12">
        {/* Cover */}
        <Cover
          src={p.cover_image}
          seed={`project:${p.id}:${p.title}`}
          label={(p.team_name || p.title).slice(0, 2)}
          className="h-[180px] w-full rounded-card border border-line sm:h-[240px]"
          size="lg"
        />

        {/* Header */}
        <header className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            {p.event_slug && p.event_title ? (
              <>
                <Link
                  href={`/events/${p.event_slug}/projects`}
                  className="rounded-md bg-accent-soft px-2 py-0.5 text-[12px] font-semibold text-accent hover:underline"
                >
                  {p.event_title}
                </Link>
                <Link href={`/events/${p.event_slug}`} className="text-[12px] text-faint hover:text-ink">
                  赛事详情 →
                </Link>
              </>
            ) : (
              <span className="rounded-md bg-ink-soft px-2 py-0.5 text-[12px] font-medium text-muted">未关联赛事</span>
            )}
            {p.status !== "published" ? (
              <span className="rounded-md bg-ink-soft px-2 py-0.5 text-[12px] font-medium text-muted">{p.status === "hidden" ? "已隐藏" : p.status}</span>
            ) : null}
            <span className="ml-auto font-mono text-[11px] text-faint" title={formatBeijing(p.created_at, true)}>
              发布于 {formatBeijing(p.created_at, true)}
            </span>
          </div>
          <h1 className="mt-2 break-words text-[26px] font-bold leading-tight tracking-[-0.03em] sm:text-[32px]">{p.title}</h1>
          {p.team_name || p.members ? (
            <p className="mt-2 text-[14px] text-muted">
              {p.team_name ? (
                <>
                  团队 <span className="font-semibold text-ink">{p.team_name}</span>
                </>
              ) : null}
              {p.team_name && p.members ? <span className="mx-1.5 text-faint" aria-hidden>·</span> : null}
              {p.members ? <span>成员：{p.members}</span> : null}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {p.user_id && p.author_handle ? (
              <Link
                href={`/u/${p.author_handle}`}
                className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-semibold text-ink hover:text-accent hover:underline"
                title={p.author_display_name ? `${p.author_display_name} · @${p.author_handle}` : `@${p.author_handle}`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-soft font-mono text-[11px] font-bold text-ink" aria-hidden>
                  {(p.author_display_name || p.author_handle).slice(0, 1).toUpperCase()}
                </span>
                <span className="truncate">{p.author_display_name || p.author_handle}</span>
                <span className="shrink-0 font-mono text-[11.5px] font-normal text-faint">@{p.author_handle}</span>
              </Link>
            ) : (
              <span className="text-[12.5px] text-faint">匿名提交</span>
            )}
            {p.status === "hidden" ? (
              <span className="rounded-md border border-accent/30 bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-accent">已隐藏 · 仅作者与管理员可见</span>
            ) : null}
            <ReportButton targetType="project" targetId={p.id} className="ml-auto" />
          </div>
          {p.tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {p.tags.map((t) => (
                <Link
                  key={t}
                  href={`/projects?tag=${encodeURIComponent(t)}`}
                  className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[11.5px] text-muted transition-colors hover:border-ink hover:text-ink"
                >
                  #{t}
                </Link>
              ))}
            </div>
          ) : null}
          {links.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {links.map((l) =>
                l.primary ? (
                  <a
                    key={l.url}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex h-[40px] items-center gap-1.5 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
                  >
                    {l.label} <span aria-hidden>↗</span>
                  </a>
                ) : (
                  <a
                    key={l.url}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-ink transition-colors hover:border-ink"
                  >
                    {l.label} <span className="font-mono text-[11px] font-normal text-faint">{hostOf(l.url)}</span> <span aria-hidden>↗</span>
                  </a>
                ),
              )}
            </div>
          ) : null}
        </header>

        {/* Body */}
        <div className="mt-6 grid gap-5 md:grid-cols-[minmax(0,1fr)_260px]">
          <div className="min-w-0">
            <section className="rounded-card border border-line bg-surface p-5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">项目简介</h2>
              {p.summary ? (
                <p className="mt-2 whitespace-pre-line break-words text-[14.5px] leading-relaxed text-ink">{p.summary}</p>
              ) : (
                <p className="mt-2 text-[14px] text-faint">作者还没有填写简介，可以直接查看仓库或 Demo。</p>
              )}
            </section>

            <section className="mt-4 rounded-card border border-line bg-surface p-5">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">链接与信息</h2>
              <dl className="mt-2 grid gap-2 text-[14px] sm:grid-cols-[110px_minmax(0,1fr)]">
                <dt className="text-[12.5px] text-faint">Demo</dt>
                <dd className="min-w-0 break-all">
                  {p.demo_url ? (
                    <a href={p.demo_url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent hover:underline">
                      {p.demo_url}
                    </a>
                  ) : (
                    <span className="text-faint">未提供</span>
                  )}
                </dd>
                <dt className="text-[12.5px] text-faint">代码仓库</dt>
                <dd className="min-w-0 break-all">
                  {p.repo_url ? (
                    <a href={p.repo_url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent hover:underline">
                      {p.repo_url}
                    </a>
                  ) : (
                    <span className="text-faint">未提供</span>
                  )}
                </dd>
                <dt className="text-[12.5px] text-faint">联系方式</dt>
                <dd className="min-w-0 break-words">{p.contact ? <span className="font-medium text-ink">{p.contact}</span> : <span className="text-faint">作者未公开</span>}</dd>
                <dt className="text-[12.5px] text-faint">提交时间</dt>
                <dd className="font-mono text-[12.5px] text-muted">{formatBeijing(p.created_at, true)}</dd>
              </dl>
            </section>
          </div>

          <aside className="space-y-4">
            <ProjectActions
              project={p}
              canManage={canManage}
              currentUserId={currentUser?.id ?? null}
              isAdmin={Boolean(currentUser?.isAdmin)}
              signedInHandle={currentUser?.handle ?? null}
            />
            <div className="rounded-card border border-line bg-surface p-4 text-[12.5px] leading-relaxed text-muted">
              <p className="font-semibold text-ink">关于作品展示</p>
              <p className="mt-1">
                作品由参赛者自行提交，HackDex 不对内容与链接做担保。发现侵权或失效链接？欢迎通过{" "}
                <Link href="/submit" className="font-semibold text-accent hover:underline">提交页</Link> 告诉我们。
              </p>
              <Link href="/projects" className="mt-3 inline-block rounded-xl border border-line bg-surface px-3.5 py-1.5 font-semibold text-ink hover:border-ink">
                ← 全部作品
              </Link>
            </div>
          </aside>
        </div>

        {/* Comments */}
        <section className="mt-6 rounded-card border border-line bg-surface p-5" aria-label="评论">
          <Comments
            targetType="project"
            targetId={p.id}
            initial={commentItems.map((c) => ({
              id: c.id,
              author_name: c.author_name,
              body: c.body,
              user_id: c.user_id,
              author_handle: c.author_handle,
              status: c.status,
              created_at: c.created_at,
            }))}
            signedInName={currentUser ? currentUser.display_name : null}
            currentUserId={currentUser?.id ?? null}
            isAdmin={Boolean(currentUser?.isAdmin)}
            loginNext={`/projects/${p.id}`}
          />
        </section>

        {related.length > 0 ? (
          <section className="mt-8" aria-label="相关作品">
            <h2 className="text-[18px] font-bold tracking-[-0.02em]">{p.event_title ? "同一赛事的其他作品" : "相似标签的作品"}</h2>
            <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((r) => (
                <li key={r.id} className="min-w-0">
                  <ProjectCard project={r} compact />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </article>
    </div>
  );
}

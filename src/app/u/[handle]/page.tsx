import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { normalizeHandle, type UserRow } from "@/lib/auth";
import { formatBeijing, hostOf } from "@/lib/format";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ handle: string }>;
}

interface ProfileTeamPost {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  role: string | null;
  skills: string | null;
  looking_for: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

interface ProfileProject {
  id: number;
  title: string;
  team_name: string | null;
  summary: string | null;
  tags: string[];
  repo_url: string | null;
  demo_url: string | null;
  event_title: string | null;
  event_slug: string | null;
  created_at: string;
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

function findUser(handleRaw: string): UserRow | null {
  const handle = normalizeHandle(handleRaw ?? "");
  if (!handle) return null;
  const row = getDb().prepare("SELECT * FROM users WHERE lower(handle) = ?").get(handle) as unknown as UserRow | undefined;
  return row ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const u = findUser(handle);
  if (!u) return { title: "用户不存在" };
  const title = `${u.display_name} (@${u.handle}) · 黑客松主页`;
  const desc =
    u.bio?.trim() ||
    `${u.handle} 在 HackDex 的黑客松主页：查看 TA 的开放组队帖与已发布作品${u.city ? `，常驻 ${u.city}` : ""}。`;
  return {
    title,
    description: desc.slice(0, 160),
    alternates: { canonical: `/u/${u.handle}` },
    openGraph: { title: `${u.display_name} (@${u.handle}) · HackDex`, description: desc.slice(0, 200) },
  };
}

function monogram(name: string): string {
  const s = name.trim();
  return s ? s.slice(0, 1).toUpperCase() : "H";
}

export default async function PublicUserProfilePage({ params }: Props) {
  const { handle } = await params;
  const u = findUser(handle);
  if (!u) notFound();

  const db = getDb();

  const teamPosts = db
    .prepare(
      `SELECT tp.id, tp.event_id, e.title AS event_title, e.slug AS event_slug, tp.role, tp.skills, tp.looking_for, tp.message, tp.status, tp.created_at
       FROM team_posts tp JOIN events e ON e.id = tp.event_id
       WHERE tp.user_id = ? AND tp.status = 'open'
       ORDER BY tp.created_at DESC, tp.id DESC LIMIT 20`,
    )
    .all(u.id) as unknown as ProfileTeamPost[];

  const projects = db
    .prepare(
      `SELECT p.id, p.title, p.team_name, p.summary, p.tags, p.repo_url, p.demo_url, p.created_at,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.title END AS event_title,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.slug END AS event_slug
       FROM projects p LEFT JOIN events e ON e.id = p.event_id
       WHERE p.user_id = ? AND p.status = 'published'
       ORDER BY p.created_at DESC, p.id DESC LIMIT 20`,
    )
    .all(u.id)
    .map((r) => {
      const row = r as unknown as Omit<ProfileProject, "tags"> & { tags: string };
      return { ...row, tags: parseTags(row.tags) } satisfies ProfileProject;
    });

  const teamPostCount = (db.prepare("SELECT COUNT(*) AS n FROM team_posts WHERE user_id = ? AND status = 'open'").get(u.id) as { n: number }).n;
  const projectCount = (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE user_id = ? AND status = 'published'").get(u.id) as { n: number }).n;
  const commentCount = (db.prepare("SELECT COUNT(*) AS n FROM post_comments WHERE user_id = ? AND status = 'published'").get(u.id) as { n: number }).n;

  const skills = (u.skills ?? "")
    .split(/[,，、;；\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const isAdmin = u.role === "admin";

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 pb-12 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        <Link href="/teams" className="hover:text-ink">找队友</Link>
        <span aria-hidden>/</span>
        <span className="truncate text-muted">@{u.handle}</span>
      </nav>

      <header className="mt-4 rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span aria-hidden className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-ink text-[26px] font-bold text-accent">
            {monogram(u.display_name || u.handle)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-words text-[24px] font-bold leading-tight tracking-[-0.03em] sm:text-[28px]">{u.display_name}</h1>
              {isAdmin ? <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">管理员</span> : null}
            </div>
            <p className="mt-1 font-mono text-[13px] text-muted">@{u.handle}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
              {u.city ? (
                <span className="inline-flex items-center gap-1">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z" />
                    <circle cx="12" cy="9.5" r="2.4" />
                  </svg>
                  {u.city}
                </span>
              ) : null}
              <span>加入于 {formatBeijing(u.created_at, false)}</span>
              {u.website ? (
                <a href={u.website} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent hover:underline">
                  {hostOf(u.website) || "个人主页"} ↗
                </a>
              ) : null}
            </div>
          </div>
        </div>

        {u.bio ? (
          <p className="mt-4 whitespace-pre-line break-words text-[14.5px] leading-relaxed text-ink">{u.bio}</p>
        ) : (
          <p className="mt-4 text-[13.5px] text-faint">TA 还没有填写自我介绍。</p>
        )}

        {skills.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {skills.map((s) => (
              <span key={s} className="rounded-full border border-line bg-paper px-2.5 py-0.5 font-mono text-[11.5px] text-muted">
                {s}
              </span>
            ))}
          </div>
        ) : null}

        <dl className="mt-5 grid grid-cols-3 gap-2">
          {[
            { label: "开放组队帖", value: teamPostCount },
            { label: "已发布作品", value: projectCount },
            { label: "评论", value: commentCount },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-line bg-paper/60 px-3 py-2.5">
              <dt className="text-[11.5px] text-faint">{s.label}</dt>
              <dd className="tabular text-[22px] font-bold leading-tight">{s.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <section className="mt-7" aria-label="开放中的组队帖">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">开放中的组队帖</h2>
          <span className="font-mono text-[11px] text-faint">最近 20 条</span>
        </div>
        {teamPosts.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-line bg-surface px-4 py-7 text-center text-[13px] text-faint">
            {u.display_name} 暂时没有开放中的组队帖。
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {teamPosts.map((p) => (
              <li key={p.id} className="rounded-card border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-green-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-green">招募中</span>
                  <Link href={`/events/${p.event_slug}/team`} className="min-w-0 truncate text-[13.5px] font-semibold text-ink hover:text-accent hover:underline">
                    {p.event_title}
                  </Link>
                  <span className="ml-auto font-mono text-[11px] text-faint">{formatBeijing(p.created_at, false)}</span>
                </div>
                {p.role || p.skills ? (
                  <p className="mt-2 text-[12.5px] text-muted">
                    {p.role ? <span>角色：{p.role}</span> : null}
                    {p.role && p.skills ? <span className="mx-1.5 text-faint" aria-hidden>·</span> : null}
                    {p.skills ? <span>技能：{p.skills}</span> : null}
                  </p>
                ) : null}
                {p.looking_for ? <p className="mt-2 text-[13.5px] font-medium leading-relaxed text-ink">想找：{p.looking_for}</p> : null}
                {p.message ? <p className="mt-1 line-clamp-3 text-[13px] leading-relaxed text-muted">{p.message}</p> : null}
                <div className="mt-3 flex flex-wrap gap-3 text-[12.5px]">
                  <Link href={`/events/${p.event_slug}/team`} className="font-semibold text-accent hover:underline">查看组队页 →</Link>
                  <Link href={`/events/${p.event_slug}`} className="text-muted hover:text-ink">赛事详情</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-label="已发布作品">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">已发布作品</h2>
          <span className="font-mono text-[11px] text-faint">最近 20 个</span>
        </div>
        {projects.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-line bg-surface px-4 py-7 text-center text-[13px] text-faint">
            {u.display_name} 暂时还没有发布作品。
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {projects.map((p) => (
              <li key={p.id} className="flex flex-col rounded-card border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {p.event_slug && p.event_title ? (
                    <Link href={`/events/${p.event_slug}/projects`} className="max-w-full truncate rounded-md bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-accent hover:underline">
                      {p.event_title}
                    </Link>
                  ) : (
                    <span className="rounded-md bg-ink-soft px-2 py-0.5 text-[11.5px] font-medium text-muted">未关联赛事</span>
                  )}
                  <span className="ml-auto font-mono text-[11px] text-faint">{formatBeijing(p.created_at, false)}</span>
                </div>
                <h3 className="mt-2 break-words text-[15.5px] font-bold leading-snug tracking-[-0.01em]">
                  <Link href={`/projects/${p.id}`} className="hover:text-accent hover:underline">{p.title}</Link>
                </h3>
                {p.team_name ? <p className="mt-1 text-[12.5px] text-muted">团队 <span className="font-semibold text-ink/85">{p.team_name}</span></p> : null}
                {p.summary ? <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted">{p.summary}</p> : null}
                {p.tags.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {p.tags.slice(0, 5).map((t) => (
                      <Link
                        key={t}
                        href={`/projects?tag=${encodeURIComponent(t)}`}
                        className="rounded-full border border-line bg-paper px-2 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-ink hover:text-ink"
                      >
                        #{t}
                      </Link>
                    ))}
                  </div>
                ) : null}
                <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <Link href={`/projects/${p.id}`} className="text-[12.5px] font-semibold text-accent hover:underline">查看作品 →</Link>
                  <span className="flex items-center gap-2 font-mono text-[11px] text-faint">
                    {p.demo_url ? <span title="有 Demo">Demo</span> : null}
                    {p.repo_url ? <span title={`代码仓库：${hostOf(p.repo_url)}`}>{hostOf(p.repo_url) || "Repo"}</span> : null}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 text-[12.5px] text-faint">
        <span>资料由用户本人填写；HackDex 不对其内容做担保。</span>
        <Link href="/teams" className="font-semibold text-accent hover:underline">← 回到组队广场</Link>
      </div>
    </div>
  );
}

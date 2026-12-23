import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { formatBeijing } from "@/lib/format";
import {
  AccountView,
  type AccountUser,
  type MyProject,
  type MySubmission,
  type MyTeamPost,
} from "./AccountView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "我的账号",
  description: "管理 HackDex 账号：个人资料、密码、站内通知，以及我发布的组队帖、作品和提交的赛事。",
  robots: { index: false, follow: true },
};

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export default async function AccountPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 py-12 sm:px-6 sm:py-16">
        <div className="rounded-card border border-line bg-surface p-6 text-center shadow-pop sm:p-8">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ink text-accent">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="8" r="3.5" />
              <path d="M4.5 20c.7-3.6 3.7-5.5 7.5-5.5s6.8 1.9 7.5 5.5" />
            </svg>
          </div>
          <div className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Account · 我的账号</div>
          <h1 className="mt-1.5 text-[24px] font-bold tracking-[-0.02em]">登录后查看你的账号</h1>
          <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-muted">
            账号是可选的——浏览、搜索、订阅都不需要登录。登录后可以管理个人资料、修改密码、查看通知，以及你发布的组队帖、作品和提交的赛事。
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/login?next=/account"
              className="inline-flex h-[42px] items-center rounded-xl bg-ink px-5 text-[14px] font-semibold text-white transition-colors hover:bg-accent"
            >
              登录 / 注册
            </Link>
            <Link
              href="/"
              className="inline-flex h-[42px] items-center rounded-xl border border-line bg-surface px-5 text-[14px] font-semibold text-ink transition-colors hover:border-ink"
            >
              先随便看看
            </Link>
          </div>
          <p className="mt-4 font-mono text-[11px] text-faint">免注册 · 无广告 · 只读浏览不需要账号</p>
        </div>
      </div>
    );
  }

  const db = getDb();

  const teamRows = db
    .prepare(
      `SELECT tp.id, tp.event_id, e.title AS event_title, e.slug AS event_slug, tp.role, tp.skills, tp.looking_for, tp.message, tp.status, tp.created_at
       FROM team_posts tp JOIN events e ON e.id = tp.event_id
       WHERE tp.user_id = ?
       ORDER BY tp.created_at DESC, tp.id DESC LIMIT 20`,
    )
    .all(user.id) as unknown as MyTeamPost[];

  const projectRows = db
    .prepare(
      `SELECT p.id, p.title, p.team_name, p.summary, p.tags, p.status, p.created_at,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.title END AS event_title,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.slug END AS event_slug
       FROM projects p LEFT JOIN events e ON e.id = p.event_id
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC, p.id DESC LIMIT 20`,
    )
    .all(user.id)
    .map((r) => {
      const row = r as unknown as Omit<MyProject, "tags"> & { tags: string };
      return { ...row, tags: parseTags(row.tags) } satisfies MyProject;
    });

  const submissionRows = db
    .prepare("SELECT id, title, status, official_url, created_at FROM submissions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20")
    .all(user.id) as unknown as MySubmission[];

  const unread = (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").get(user.id) as { n: number }).n;

  const accountUser: AccountUser = {
    id: user.id,
    handle: user.handle,
    display_name: user.display_name,
    role: user.role,
    email: user.email,
    bio: user.bio,
    city: user.city,
    skills: user.skills,
    website: user.website,
    created_at: user.created_at,
    banned_until: user.banned_until,
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        <span className="text-muted">我的账号</span>
      </nav>
      <div className="mb-5 mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Account · 我的账号</div>
          <p className="mt-1 text-[13px] text-muted">加入 HackDex 于 {formatBeijing(user.created_at, true)}</p>
        </div>
        <Link href="/me" className="text-[12.5px] font-medium text-muted hover:text-accent">
          浏览记录与收藏（本机）→
        </Link>
      </div>
      <AccountView user={accountUser} teamPosts={teamRows} projects={projectRows} submissions={submissionRows} initialUnread={unread} />
    </div>
  );
}

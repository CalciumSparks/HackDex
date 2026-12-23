import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { listReports, pendingReportCount, reportReasonLabel } from "@/lib/posts";
import { AdminLoginRequired } from "../AdminNav";
import { AdminFrame } from "../AdminFrame";
import { PostsAdmin, type ContentCounts, type ContentItem, type ReportItem } from "./PostsAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "举报与内容管理 · HackDex 管理后台",
  robots: { index: false, follow: false },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function loadContent(db: ReturnType<typeof getDb>, limit: number): ContentItem[] {
  const items: ContentItem[] = [];
  const posts = db
    .prepare(
      `SELECT tp.id, tp.author_name, tp.looking_for, tp.message, tp.status, tp.created_at, tp.user_id, tp.report_count, e.title AS event_title, e.slug AS event_slug
       FROM team_posts tp LEFT JOIN events e ON e.id = tp.event_id ORDER BY tp.created_at DESC, tp.id DESC LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];
  for (const r of posts) {
    items.push({
      type: "team_post",
      id: Number(r.id),
      title: `${r.author_name as string} · ${(r.event_title as string | null) ?? "赛事"}`,
      author: r.author_name as string,
      body: ((r.looking_for as string | null) || (r.message as string | null) || "").slice(0, 300) || null,
      status: String(r.status),
      created_at: String(r.created_at),
      user_id: (r.user_id as number | null) ?? null,
      report_count: Number(r.report_count ?? 0),
      link: r.event_slug ? `/events/${r.event_slug as string}/team` : "/teams",
      event_title: (r.event_title as string | null) ?? null,
    });
  }
  const projects = db
    .prepare("SELECT id, title, team_name, members, summary, status, created_at, user_id, report_count FROM projects ORDER BY created_at DESC, id DESC LIMIT ?")
    .all(limit) as Record<string, unknown>[];
  for (const r of projects) {
    items.push({
      type: "project",
      id: Number(r.id),
      title: String(r.title),
      author: (r.team_name as string | null) ?? (r.members as string | null) ?? null,
      body: ((r.summary as string | null) ?? "").slice(0, 300) || null,
      status: String(r.status),
      created_at: String(r.created_at),
      user_id: (r.user_id as number | null) ?? null,
      report_count: Number(r.report_count ?? 0),
      link: `/projects/${r.id as number}`,
    });
  }
  const comments = db
    .prepare(
      `SELECT c.id, c.target_type, c.target_id, c.author_name, c.body, c.status, c.created_at, c.user_id,
              (SELECT COUNT(*) FROM post_reports r WHERE r.target_type = 'comment' AND r.target_id = c.id AND r.status = 'pending') AS report_count
       FROM post_comments c ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];
  for (const r of comments) {
    const tt = String(r.target_type);
    items.push({
      type: "comment",
      id: Number(r.id),
      title: `${r.author_name as string} 的评论 · ${tt === "project" ? "作品" : "组队帖"} #${r.target_id as number}`,
      author: r.author_name as string,
      body: (r.body as string).slice(0, 300),
      status: String(r.status),
      created_at: String(r.created_at),
      user_id: (r.user_id as number | null) ?? null,
      report_count: Number(r.report_count ?? 0),
      link: tt === "project" ? `/projects/${r.target_id as number}` : null,
    });
  }
  items.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return items.slice(0, limit);
}

export default async function AdminPostsPage({ searchParams }: Props) {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;

  const sp = await searchParams;
  const tabRaw = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const initialTab: "reports" | "content" = tabRaw === "content" ? "content" : "reports";

  const db = getDb();
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const reports: ReportItem[] = listReports(db, "pending", 100).map((r) => ({ ...r, reason_label: reportReasonLabel(r.reason), target_type: r.target_type as ReportItem["target_type"] }));
  const reportCounts = { pending: pendingReportCount(db), resolved: one("SELECT COUNT(*) AS n FROM post_reports WHERE status = 'resolved'"), dismissed: one("SELECT COUNT(*) AS n FROM post_reports WHERE status = 'dismissed'") };
  const contentCounts: ContentCounts = {
    teamPosts: { open: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'open'"), closed: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'closed'"), hidden: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'hidden'") },
    projects: { published: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'published'"), hidden: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'hidden'") },
    comments: { published: one("SELECT COUNT(*) AS n FROM post_comments WHERE status = 'published'"), hidden: one("SELECT COUNT(*) AS n FROM post_comments WHERE status = 'hidden'") },
  };

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">社区治理</span>
            <span className="font-mono text-[11px] text-faint">reports · team posts · projects · comments</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">举报与内容管理</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            处理用户对组队帖、作品展示与评论的举报，并统一管理全部社区内容：隐藏（保留记录、对外不可见）、恢复或彻底删除。
            每次操作都会写入 <code className="font-mono text-[12px]">moderation_actions</code> 与审计日志。
          </p>
        </header>

        <PostsAdmin
          initialTab={initialTab}
          initialReports={reports}
          initialReportCounts={reportCounts}
          initialContent={loadContent(db, 80)}
          initialContentCounts={contentCounts}
        />
        <div className="h-10" />
      </div>
    </AdminFrame>
  );
}

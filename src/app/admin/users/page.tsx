import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { AdminLoginRequired } from "../AdminNav";
import { AdminFrame } from "../AdminFrame";
import { UsersAdmin, type AdminUserRow } from "./UsersAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "用户管理 · HackDex 管理后台",
  robots: { index: false, follow: false },
};

export default async function AdminUsersPage() {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;

  const db = getDb();
  const items = db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.email, u.role, u.banned_until, u.created_at, u.last_seen_at,
              (SELECT COUNT(*) FROM team_posts tp WHERE tp.user_id = u.id) AS team_posts,
              (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS projects,
              (SELECT COUNT(*) FROM post_comments c WHERE c.user_id = u.id) AS comments,
              (SELECT COUNT(*) FROM submissions s WHERE s.user_id = u.id) AS submissions
       FROM users u ORDER BY (u.role = 'admin') DESC, u.id DESC LIMIT 300`,
    )
    .all() as unknown as AdminUserRow[];
  const plainItems: AdminUserRow[] = items.map((r) => ({ ...r }));
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const counts = {
    total: one("SELECT COUNT(*) AS n FROM users"),
    admins: one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
    banned: one("SELECT COUNT(*) AS n FROM users WHERE banned_until IS NOT NULL AND julianday(banned_until) > julianday('now')"),
  };

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">账号治理</span>
            <span className="font-mono text-[11px] text-faint">promote / demote · ban / unban</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">用户管理</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            查看注册账号及其发布内容数量，调整管理员角色或封禁违规账号。封禁会吊销该用户的全部会话并禁止其登录 / 发帖，到期后自动恢复。
          </p>
        </header>

        <UsersAdmin initialItems={plainItems} initialCounts={counts} currentUserId={gate.user?.id ?? null} />
        <div className="h-10" />
      </div>
    </AdminFrame>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { listTeamPosts } from "@/lib/community";
import { TeamAdmin } from "./TeamAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "组队帖管理 · 社区治理",
  robots: { index: false, follow: false },
};

export default function AdminTeamsPage() {
  const db = getDb();
  // All posts, both open and closed, regardless of whether the event has ended.
  const posts = listTeamPosts(db, { includeClosed: true, limit: 300 });
  const openCount = posts.filter((p) => p.status === "open").length;
  const closedCount = posts.length - openCount;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-5 pt-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">社区治理</span>
          <span className="font-mono text-[11px] text-faint">本地工具 · 仅开发环境</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">组队帖管理</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
          「找队友」板块的全部组队帖（含已关闭）。开放帖会在赛事结束后自动从公开列表消失；发现广告、骚扰或失效信息时，可以在这里关闭、重新打开或删除。
          这里的操作<strong className="font-semibold text-ink">没有鉴权</strong>（与本项目其它 /api/admin/* 一致，仅面向本地 / 开发环境）。作品展示的删除由提交者自己的 <code className="font-mono text-[12px]">owner_token</code> 控制。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/admin/claims" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">认领与纠错队列</Link>
          <Link href="/admin/merge" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">疑似重复队列</Link>
          <Link href="/teams" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">公开组队页</Link>
          <Link href="/" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">回到站点</Link>
        </div>
      </header>

      <TeamAdmin posts={posts} stats={{ total: posts.length, open: openCount, closed: closedCount }} />
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { SubmitForm } from "./SubmitForm";
import { formatBeijing } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "提交赛事 / 纠错",
  description: "主办方或发现新赛事的用户可以在这里提交黑客松信息；HackDex 会在核验官方来源后纳入索引。",
};

export default function SubmitPage() {
  const db = getDb();
  const recent = db
    .prepare("SELECT id, title, status, created_at FROM submissions ORDER BY id DESC LIMIT 5")
    .all() as { id: number; title: string; status: string; created_at: string }[];
  const pending = (db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'").get() as { n: number }).n;

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-8">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">Contribute</div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">提交一场赛事，或帮我们纠错</h1>
        <p className="mt-3 max-w-3xl text-[14.5px] leading-relaxed text-muted">
          HackDex 的索引来自公开数据源。如果有一场即将开始的黑客松还没被收录，或者你发现某条信息已经过期、有误（你是主办方也欢迎直接更正），请填写下面的表单。
          我们只收录<b className="font-semibold text-ink">能追溯到官方页面</b>的信息——所以「官方链接」是最重要的一栏。
        </p>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 rounded-card border border-line bg-surface p-5 sm:p-6">
          <SubmitForm />
        </div>
        <aside className="space-y-4">
          <div className="rounded-card border border-line bg-surface p-4">
            <h2 className="text-[14px] font-bold">我们怎么审核</h2>
            <ol className="mt-2 space-y-2 text-[13px] leading-relaxed text-muted">
              <li><span className="font-mono text-faint">01</span> 打开你提供的官方 / 报名链接，确认赛事存在且仍可报名。</li>
              <li><span className="font-mono text-faint">02</span> 把日期、截止时间、形式、奖金逐项对照官方页面。</li>
              <li><span className="font-mono text-faint">03</span> 跑一次去重——如果已有条目，就把你的提交作为新的来源合并进去。</li>
              <li><span className="font-mono text-faint">04</span> 发布后详情页会标注该来源与核验时间。</li>
            </ol>
          </div>
          <div className="rounded-card border border-line bg-surface p-4">
            <h2 className="text-[14px] font-bold">当前待审核</h2>
            <p className="mt-1 font-mono text-[26px] font-bold leading-none">{pending}</p>
            <p className="mt-1 text-[12px] text-faint">条用户提交等待核验</p>
            {recent.length > 0 ? (
              <ul className="mt-3 space-y-1.5 border-t border-line pt-2.5 text-[12.5px]">
                {recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-ink/85">{r.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-faint">{formatBeijing(r.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="rounded-card border border-line bg-surface p-4">
            <h2 className="text-[14px] font-bold">不想填表？</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              也可以直接<a href="/api/events" className="font-medium text-accent hover:underline">用我们的开放 JSON API</a> 批量拉取数据，或查看<a href="/sources" className="font-medium text-accent hover:underline">数据源与方法论</a>。
            </p>
            <Link href="/" className="mt-2 inline-block text-[13px] font-medium text-muted hover:text-accent">← 回到赛事列表</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

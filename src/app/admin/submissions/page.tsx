import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { AdminLoginRequired } from "../AdminNav";
import { AdminFrame } from "../AdminFrame";
import { SubmissionsAdmin, type SubmissionEventRef, type SubmissionItem } from "./SubmissionsAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "投稿审核 · HackDex 管理后台",
  robots: { index: false, follow: false },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminSubmissionsPage({ searchParams }: Props) {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;

  const sp = await searchParams;
  const raw = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const status: "pending" | "approved" | "rejected" | "all" = raw === "approved" || raw === "rejected" || raw === "all" ? raw : "pending";

  const db = getDb();
  const items =
    status === "all"
      ? (db.prepare("SELECT * FROM submissions ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 100").all() as unknown as SubmissionItem[]).map((r) => ({ ...r }))
      : (db.prepare("SELECT * FROM submissions WHERE status = ? ORDER BY id DESC LIMIT 100").all(status) as unknown as SubmissionItem[]).map((r) => ({ ...r }));
  const count = (s: string) => (db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = ?").get(s) as { n: number }).n;
  const counts = { pending: count("pending"), approved: count("approved"), rejected: count("rejected"), all: count("pending") + count("approved") + count("rejected") };
  const events = db
    .prepare(
      `SELECT id, slug, title, is_active FROM events
       WHERE merged_into IS NULL
       ORDER BY (is_active = 0), (COALESCE(end_date, start_date) IS NULL), COALESCE(end_date, start_date) DESC, updated_at DESC
       LIMIT 120`,
    )
    .all() as unknown as SubmissionEventRef[];
  const plainEvents: SubmissionEventRef[] = events.map((r) => ({ ...r }));

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">投稿审核</span>
            <span className="font-mono text-[11px] text-faint">approve → create / merge · reject · reopen</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">投稿审核</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            用户在 <Link href="/submit" className="font-medium text-accent hover:underline">/submit</Link> 提交的赛事信息。点击
            <b className="font-semibold text-ink">「通过并新建赛事」</b>会以人工补录形式建档并标记审核通过；
            在「合并到赛事 ID」里填写已有赛事的 ID 或 slug，则会把这条投稿作为新来源记录附加到该赛事并刷新其字段。
          </p>
        </header>

        <SubmissionsAdmin initialItems={items} initialStatus={status} initialCounts={counts} initialEvents={plainEvents} />
        <div className="h-10" />
      </div>
    </AdminFrame>
  );
}

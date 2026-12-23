import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { AdminLoginRequired } from "../AdminNav";
import { AdminFrame } from "../AdminFrame";
import { EventsAdmin } from "./EventsAdmin";
import type { AdminEventListItem } from "./types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "赛事管理 · HackDex 管理后台",
  robots: { index: false, follow: false },
};

export default async function AdminEventsPage() {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;

  const db = getDb();
  const items = db
    .prepare(
      `SELECT e.id, e.slug, e.title, e.organizer, e.mode, e.city, e.country_code, e.start_date, e.end_date, e.reg_deadline,
              e.is_active, e.featured, e.manual_override, e.merged_into, e.source_count, e.quality_score, e.official_url,
              e.prize_raw, e.cost, e.fee_raw, e.fee_amount, e.fee_currency, e.curated_note, e.updated_at,
              (SELECT group_concat(DISTINCT es.source_id) FROM event_sources es WHERE es.event_id = e.id AND es.is_active = 1) AS sources
       FROM events e WHERE e.is_active = 1 AND e.merged_into IS NULL
       ORDER BY e.featured DESC, e.updated_at DESC, e.id DESC LIMIT 60`,
    )
    .all() as unknown as AdminEventListItem[];
  const plainItems: AdminEventListItem[] = items.map((r) => ({ ...r }));
  const total = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE is_active = 1 AND merged_into IS NULL").get() as { n: number }).n;

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">赛事策展</span>
            <span className="font-mono text-[11px] text-faint">featured · hide / restore · manual edit · create</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">赛事管理</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            搜索、筛选并策展全部收录赛事：设为精选、隐藏 / 恢复、从来源重新合并、重建索引，或选中一场赛事直接编辑标题、日期、截止时间、参与形式、城市、奖金、链接、报名费、赛道、资格、标签与内部备注。
            人工修改会设置 <code className="font-mono text-[12px]">manual_override=1</code> 并写入变更记录，自动采集不再覆盖。
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[12.5px]">
            <Link href="/admin/submissions" className="rounded-xl border border-line bg-surface px-3 py-1.5 font-semibold hover:border-ink">投稿审核 →</Link>
            <Link href="/admin/merge" className="rounded-xl border border-line bg-surface px-3 py-1.5 font-semibold hover:border-ink">疑似重复队列 →</Link>
            <Link href="/sources" className="rounded-xl border border-line bg-surface px-3 py-1.5 font-semibold hover:border-ink">数据源与核验 →</Link>
          </div>
        </header>

        <EventsAdmin initialItems={plainItems} initialTotal={total} />
        <div className="h-10" />
      </div>
    </AdminFrame>
  );
}

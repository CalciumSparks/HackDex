import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { MergeQueue, type CandidateView } from "./MergeQueue";
import { AdminFrame } from "@/app/admin/AdminFrame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "疑似重复队列 · 数据治理",
  robots: { index: false, follow: false },
};

interface Row {
  id: number;
  event_a: number;
  event_b: number;
  score: number;
  title_score: number;
  reasons: string;
  decision: string;
  created_at: string;
  resolved_at: string | null;
}

export default function MergeQueuePage() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT m.id, m.event_a, m.event_b, m.score, m.title_score, m.reasons, m.decision, m.created_at, m.resolved_at
       FROM merge_candidates m
       ORDER BY CASE m.decision WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, m.score DESC, m.id DESC
       LIMIT 120`,
    )
    .all() as unknown as Row[];
  const pending = rows.filter((r) => r.decision === "pending");
  const resolved = rows.filter((r) => r.decision !== "pending");

  const ids = [...new Set(rows.flatMap((r) => [r.event_a, r.event_b]))];
  const events = new Map<number, { id: number; slug: string; title: string; title_alt: string | null; organizer: string | null; start_date: string | null; end_date: string | null; city: string | null; country_code: string | null; mode: string; prize_cny: number | null; prize_raw: string | null; locale: string; is_active: number; merged_into: number | null; source_count: number; quality_score: number | null; sources: string; cover_image: string | null }>();
  if (ids.length > 0) {
    const placeholders = ids.map(() => "?").join(",");
    const evRows = db
      .prepare(
        `SELECT e.id, e.slug, e.title, e.title_alt, e.organizer, e.start_date, e.end_date, e.city, e.country_code, e.mode, e.prize_cny, e.prize_raw,
                e.locale, e.is_active, e.merged_into, e.source_count, e.quality_score, e.cover_image,
                (SELECT group_concat(DISTINCT es.source_id) FROM event_sources es WHERE es.event_id = e.id AND es.is_active = 1) AS sources
         FROM events e WHERE e.id IN (${placeholders})`,
      )
      .all(...ids) as unknown as { id: number; slug: string; title: string; title_alt: string | null; organizer: string | null; start_date: string | null; end_date: string | null; city: string | null; country_code: string | null; mode: string; prize_cny: number | null; prize_raw: string | null; locale: string; is_active: number; merged_into: number | null; source_count: number; quality_score: number | null; sources: string | null; cover_image: string | null }[];
    for (const e of evRows) events.set(e.id, { ...e, sources: e.sources ?? "" });
  }

  const sourceNames = Object.fromEntries((db.prepare("SELECT id, name FROM sources").all() as { id: string; name: string }[]).map((s) => [s.id, s.name]));

  const toView = (r: Row): CandidateView => {
    const a = events.get(r.event_a);
    const b = events.get(r.event_b);
    const parse = (s: string | null): string[] => {
      try {
        return JSON.parse(s ?? "[]") as string[];
      } catch {
        return [];
      }
    };
    const side = (e: typeof a) =>
      e
        ? {
            id: e.id, slug: e.slug, title: e.title, titleAlt: e.title_alt, organizer: e.organizer, startDate: e.start_date, endDate: e.end_date,
            city: e.city, country: e.country_code, mode: e.mode, prizeRaw: e.prize_raw, prizeCny: e.prize_cny, locale: e.locale,
            isActive: e.is_active === 1 && e.merged_into === null, sourceCount: e.source_count, quality: e.quality_score,
            sources: e.sources.split(",").filter(Boolean).map((id) => sourceNames[id] ?? id), mergedInto: e.merged_into,
          }
        : null;
    return { id: r.id, score: r.score, titleScore: r.title_score, reasons: parse(r.reasons), decision: r.decision, createdAt: r.created_at, resolvedAt: r.resolved_at, a: side(a), b: side(b) };
  };

  const mergedCount = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE merged_into IS NOT NULL").get() as { n: number }).n;
  const rejectedCount = (db.prepare("SELECT COUNT(*) AS n FROM merge_candidates WHERE decision = 'rejected'").get() as { n: number }).n;

  return (
    <AdminFrame>

    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-5 pt-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">数据治理</span>
          <span className="font-mono text-[11px] text-faint">本地工具 · 仅开发环境</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">疑似重复队列</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
          自动合并只在高置信度时发生；其余相似但不够确定的赛事对会排在这里，由人工判断是否同一场。
          <b className="font-semibold text-ink">合并</b> 会把两条记录的所有来源汇总到信息更完整的那一条，旧链接永久重定向；
          <b className="font-semibold text-ink">不是重复</b> 会把这一对移出队列，避免重复打扰。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/sources" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">数据源与核验</Link>
          <Link href="/" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">回到站点</Link>
        </div>
      </header>

      <MergeQueue pending={pending.map(toView)} resolved={resolved.map(toView)} stats={{ pending: pending.length, merged: mergedCount, rejected: rejectedCount }} />
    </div>
    </AdminFrame>
  );
}

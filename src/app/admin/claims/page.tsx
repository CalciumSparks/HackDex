import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { ClaimsQueue, type ClaimView, type CorrectionView, type ResolvedView } from "./ClaimsQueue";
import { AdminFrame } from "@/app/admin/AdminFrame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主办方认领与纠错队列 · 数据治理",
  robots: { index: false, follow: false },
};

/** Human labels for correction fields (mirrors the select options in ClaimButtons.tsx). */
const FIELD_LABELS: Record<string, string> = {
  title: "赛事名称",
  start_date: "开始日期",
  end_date: "结束日期",
  reg_deadline: "报名截止时间",
  mode: "参与形式",
  city: "城市",
  prize_raw: "奖金 / 奖品",
  organizer: "主办方",
  official_url: "官方链接",
  eligibility_raw: "参赛资格",
  fee: "报名费用",
};

interface EventLite {
  id: number;
  slug: string;
  title: string;
  organizer: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  mode: string;
  city: string | null;
  prize_raw: string | null;
  official_url: string | null;
  eligibility_raw: string | null;
  cost: string;
  fee_raw: string | null;
  fee_amount: number | null;
  fee_currency: string | null;
  is_active: number;
  merged_into: number | null;
}

/** Current stored value of an event field, as shown next to a correction suggestion. */
function currentValue(ev: EventLite | undefined, field: string): string {
  if (!ev) return "—";
  switch (field) {
    case "title": return ev.title;
    case "start_date": return ev.start_date ?? "";
    case "end_date": return ev.end_date ?? "";
    case "reg_deadline": return ev.reg_deadline ?? "";
    case "mode": return ev.mode;
    case "city": return ev.city ?? "";
    case "prize_raw": return ev.prize_raw ?? "";
    case "organizer": return ev.organizer ?? "";
    case "official_url": return ev.official_url ?? "";
    case "eligibility_raw": return ev.eligibility_raw ?? "";
    case "fee": {
      const parts = [ev.cost !== "unknown" ? ev.cost : null, ev.fee_raw, ev.fee_amount !== null && ev.fee_currency ? `${ev.fee_currency} ${ev.fee_amount}` : null].filter(Boolean);
      return parts.join(" · ");
    }
    default: return "";
  }
}

interface ClaimRow {
  id: number;
  event_id: number;
  organizer_name: string;
  contact_email: string | null;
  role: string | null;
  evidence_url: string | null;
  message: string | null;
  status: string;
  reviewer_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

interface CorrectionRow {
  id: number;
  event_id: number;
  field: string;
  suggested_value: string;
  note: string | null;
  contact: string | null;
  status: string;
  created_at: string;
  reviewed_at: string | null;
}

export default function AdminClaimsPage() {
  const db = getDb();

  const claimRows = db.prepare("SELECT * FROM claims ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 400").all() as unknown as ClaimRow[];
  const correctionRows = db.prepare("SELECT * FROM corrections ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT 400").all() as unknown as CorrectionRow[];

  const eventIds = [...new Set([...claimRows.map((c) => c.event_id), ...correctionRows.map((c) => c.event_id)])];
  const events = new Map<number, EventLite>();
  if (eventIds.length > 0) {
    const ph = eventIds.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT id, slug, title, organizer, start_date, end_date, reg_deadline, mode, city, prize_raw, official_url,
                eligibility_raw, cost, fee_raw, fee_amount, fee_currency, is_active, merged_into
         FROM events WHERE id IN (${ph})`,
      )
      .all(...eventIds) as unknown as EventLite[];
    for (const e of rows) events.set(e.id, e);
  }

  const pendingClaims: ClaimView[] = claimRows
    .filter((c) => c.status === "pending")
    .map((c) => ({
      id: c.id,
      eventId: c.event_id,
      eventSlug: events.get(c.event_id)?.slug ?? null,
      eventTitle: events.get(c.event_id)?.title ?? `#${c.event_id}`,
      eventOrganizer: events.get(c.event_id)?.organizer ?? null,
      organizerName: c.organizer_name,
      contactEmail: c.contact_email,
      role: c.role,
      evidenceUrl: c.evidence_url,
      message: c.message,
      createdAt: c.created_at,
    }));

  const pendingCorrections: CorrectionView[] = correctionRows
    .filter((c) => c.status === "pending")
    .map((c) => {
      const ev = events.get(c.event_id);
      return {
        id: c.id,
        eventId: c.event_id,
        eventSlug: ev?.slug ?? null,
        eventTitle: ev?.title ?? `#${c.event_id}`,
        field: c.field,
        fieldLabel: FIELD_LABELS[c.field] ?? c.field,
        currentValue: currentValue(ev, c.field),
        suggestedValue: c.suggested_value,
        note: c.note,
        contact: c.contact,
        createdAt: c.created_at,
      };
    });

  const resolved: ResolvedView[] = [
    ...claimRows
      .filter((c) => c.status !== "pending")
      .map((c): ResolvedView => ({
        kind: "claim",
        id: c.id,
        eventSlug: events.get(c.event_id)?.slug ?? null,
        eventTitle: events.get(c.event_id)?.title ?? `#${c.event_id}`,
        status: c.status,
        summary: `认领：${c.organizer_name}${c.contact_email ? ` <${c.contact_email}>` : ""}${c.role ? ` · ${c.role}` : ""}`,
        reviewerNote: c.reviewer_note,
        createdAt: c.created_at,
        reviewedAt: c.reviewed_at,
      })),
    ...correctionRows
      .filter((c) => c.status !== "pending")
      .map((c): ResolvedView => ({
        kind: "correction",
        id: c.id,
        eventSlug: events.get(c.event_id)?.slug ?? null,
        eventTitle: events.get(c.event_id)?.title ?? `#${c.event_id}`,
        status: c.status,
        summary: `纠错：${FIELD_LABELS[c.field] ?? c.field} → ${c.suggested_value.slice(0, 120)}`,
        reviewerNote: null,
        createdAt: c.created_at,
        reviewedAt: c.reviewed_at,
      })),
  ].sort((a, b) => (b.reviewedAt ?? b.createdAt).localeCompare(a.reviewedAt ?? a.createdAt));

  const stats = {
    pendingClaims: pendingClaims.length,
    pendingCorrections: pendingCorrections.length,
    approved: claimRows.filter((c) => c.status === "approved").length + correctionRows.filter((c) => c.status === "resolved").length,
    rejected: claimRows.filter((c) => c.status === "rejected").length + correctionRows.filter((c) => c.status === "rejected").length,
  };

  return (
    <AdminFrame>

    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-5 pt-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">数据治理</span>
          <span className="font-mono text-[11px] text-faint">本地工具 · 仅开发环境</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">主办方认领与纠错队列</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
          用户在赛事详情页提交的「主办方认领」与「纠错」会先进入这里，由人工对照官方页面核对后再处理。
          <b className="font-semibold text-ink">通过 / 采纳</b> 只更新队列状态，<b className="font-semibold text-ink">不会自动改动赛事数据</b>——请确认官方页面后，再在数据侧手动更正（必要时开启 manual_override）。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/admin/merge" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">疑似重复队列</Link>
          <Link href="/sources" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">数据源与核验</Link>
          <Link href="/" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">回到站点</Link>
        </div>
      </header>

      <ClaimsQueue stats={stats} pendingClaims={pendingClaims} pendingCorrections={pendingCorrections} resolved={resolved} />
    </div>
    </AdminFrame>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { verifyOrganizerToken, organizerEditableSnapshot, ORGANIZER_FIELDS, ORGANIZER_FIELD_LABELS, ORGANIZER_FIELD_HINTS } from "@/lib/organizer";
import { formatBeijing } from "@/lib/format";
import { OrganizerEditor, type OrganizerEditorProps } from "./OrganizerEditor";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主办方自助后台 · HackDex",
  robots: { index: false, follow: false },
};

interface Props {
  params: Promise<{ token: string }>;
}

function InvalidState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center px-4 py-24 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-ink text-accent">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 9v5M12 17.5h.01M10.3 4.2 2.8 17.2a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" /></svg>
      </div>
      <h1 className="mt-5 text-[24px] font-bold tracking-[-0.02em]">{title}</h1>
      <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted">{detail}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" className="rounded-xl bg-ink px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-accent">回到 HackDex</Link>
        <Link href="/submit" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13.5px] font-semibold hover:border-ink">重新提交认领 / 纠错</Link>
      </div>
    </div>
  );
}

export default async function OrganizerPage({ params }: Props) {
  const { token } = await params;
  const db = getDb();
  const auth = verifyOrganizerToken(db, token);
  if (!auth) {
    return <InvalidState title="编辑链接无效或已过期" detail="主办方自助编辑链接有效期 180 天，且可能已被管理员吊销。如果认领已经通过，请联系我们重新签发，或在赛事详情页重新提交认领 / 纠错。" />;
  }
  type Row = Parameters<typeof organizerEditableSnapshot>[0] & { slug: string; merged_into: number | null; is_active: number };
  const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(auth.eventId) as Row | undefined;
  if (!ev) return <InvalidState title="赛事不存在" detail="这条赛事记录可能已被移除。" />;
  if (ev.merged_into || !ev.is_active) {
    return <InvalidState title="这条记录已并入其它条目" detail="你的赛事在去重合并中被归入了一条更完整的记录。请回到站点搜索赛事名称，在其详情页重新提交认领。" />;
  }

  const props: OrganizerEditorProps = {
    token,
    event: { id: ev.id, slug: ev.slug, title: ev.title, startDate: ev.start_date, endDate: ev.end_date },
    values: organizerEditableSnapshot(ev),
    fields: ORGANIZER_FIELDS.map((f) => ({ key: f, label: ORGANIZER_FIELD_LABELS[f], hint: ORGANIZER_FIELD_HINTS[f] })),
    organizer: { name: auth.row.organizer_name, email: auth.row.contact_email, expiresAt: auth.row.expires_at },
    lastVerifiedAt: ev.last_verified_at,
  };

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
      <header className="border-b border-line pb-5 pt-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">主办方自助后台</span>
          <span className="font-mono text-[11px] text-faint">由 {auth.row.organizer_name} 认领 · 链接有效期至 {formatBeijing(auth.row.expires_at)}</span>
        </div>
        <h1 className="mt-2 text-[26px] font-bold leading-tight tracking-[-0.025em] sm:text-[32px]">{ev.title}</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
          感谢认领！在这里可以直接更新赛事信息——修改会立即生效并在赛事详情页的「最近变动」中记录，之后我们的自动采集也不会覆盖你改过的字段。
          请只修改你有把握、且能在官方页面核实的信息。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/events/${ev.slug}`} className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">查看赛事详情页 ↗</Link>
          <Link href={`/events/${ev.slug}/team`} className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">组队帖</Link>
          <Link href={`/events/${ev.slug}/projects`} className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">作品展示</Link>
        </div>
      </header>
      <OrganizerEditor {...props} />
    </div>
  );
}

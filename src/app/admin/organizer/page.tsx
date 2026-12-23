import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { listOrganizerTokens, TOKEN_TTL_DAYS } from "@/lib/organizer";
import { formatBeijing } from "@/lib/format";
import { TokenTable } from "./TokenTable";
import { AdminFrame } from "@/app/admin/AdminFrame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "主办方编辑链接 · 数据治理",
  robots: { index: false, follow: false },
};

export default function AdminOrganizerPage() {
  const db = getDb();
  const tokens = listOrganizerTokens(db, 200);
  const active = tokens.filter((t) => t.active).length;
  return (
    <AdminFrame>

    <div className="mx-auto w-full max-w-[1100px] px-4 sm:px-6">
      <header className="border-b border-line pb-5 pt-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">数据治理</span>
          <span className="font-mono text-[11px] text-faint">本地工具 · 仅开发环境</span>
        </div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">主办方编辑链接</h1>
        <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
          认领通过后签发的自助编辑链接。链接有效期为 {TOKEN_TTL_DAYS} 天，服务端只保存哈希，因此原始链接只会在签发那一刻显示一次；如果主办方弄丢了，可以在这里吊销旧链接，再到 <Link href="/admin/claims" className="font-medium text-accent hover:underline">认领队列</Link> 或下方重新签发（旧链接不会失效除非吊销）。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/claims" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">认领与纠错队列</Link>
          <Link href="/admin/merge" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">疑似重复队列</Link>
          <Link href="/admin/teams" className="rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink">组队帖管理</Link>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-card border border-line bg-line">
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none text-accent">{active}</div><div className="mt-1.5 text-[12.5px] text-muted">有效中</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{tokens.length - active}</div><div className="mt-1.5 text-[12.5px] text-muted">已过期 / 已吊销</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{tokens.length}</div><div className="mt-1.5 text-[12.5px] text-muted">累计签发</div></div>
      </div>

      {tokens.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">还没有签发过编辑链接</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">在认领队列通过一条主办方认领后，这里会自动出现对应的编辑链接记录。</p>
        </div>
      ) : (
        <TokenTable
          initial={tokens.map((t) => ({
            id: t.id,
            eventId: t.event_id,
            eventTitle: t.event_title,
            eventSlug: t.event_slug,
            organizerName: t.organizer_name,
            contactEmail: t.contact_email,
            tokenPrefix: t.token_prefix,
            createdAt: formatBeijing(t.created_at, true),
            expiresAt: formatBeijing(t.expires_at, true),
            lastUsedAt: t.last_used_at ? formatBeijing(t.last_used_at, true) : null,
            revokedAt: t.revoked_at ? formatBeijing(t.revoked_at, true) : null,
            active: t.active,
          }))}
        />
      )}
      <p className="mt-8 text-center text-[12px] text-faint">编辑链接的权限范围仅限单条赛事的白名单字段；所有修改都会记录在赛事的「最近变动」中。</p>
    </div>
    </AdminFrame>
  );
}

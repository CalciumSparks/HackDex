"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface CandidateSide {
  id: number;
  slug: string;
  title: string;
  titleAlt: string | null;
  organizer: string | null;
  startDate: string | null;
  endDate: string | null;
  city: string | null;
  country: string | null;
  mode: string;
  prizeRaw: string | null;
  prizeCny: number | null;
  locale: string;
  isActive: boolean;
  sourceCount: number;
  quality: number | null;
  sources: string[];
  mergedInto: number | null;
}

export interface CandidateView {
  id: number;
  score: number;
  titleScore: number;
  reasons: string[];
  decision: string;
  createdAt: string;
  resolvedAt: string | null;
  a: CandidateSide | null;
  b: CandidateSide | null;
}

const REASON_ZH: Record<string, string> = {
  "base-title-equal": "基础名完全一致",
  "base-title-contains": "基础名包含",
  "organizer-match": "主办方一致",
  "date-overlap": "日期重叠",
  "org+date": "主办方 + 日期",
  "edition-mismatch": "届次/年份不同",
  "title-match-but-dates-differ": "同名但日期不同",
  "country-mismatch": "国家不同",
  "carried-over": "随合并带入",
};

function reasonLabel(r: string): string {
  if (REASON_ZH[r]) return REASON_ZH[r];
  const [k, v] = r.split(":");
  if (k === "word-dice") return `词相似 ${v}`;
  if (k === "bigram") return `字形相似 ${v}`;
  if (k === "cjk-bigrams") return `中文二元组 ${v}`;
  if (k === "same-host") return `同域名 ${v ?? ""}`.trim();
  return r;
}

function SideCard({ side, other }: { side: CandidateSide | null; other: CandidateSide | null }) {
  if (!side) return <div className="rounded-xl border border-dashed border-line p-4 text-[13px] text-faint">条目已不存在</div>;
  const isBetter = other ? side.sourceCount > other.sourceCount || (side.sourceCount === other.sourceCount && (side.quality ?? 0) >= (other.quality ?? 0)) : true;
  return (
    <div className={`min-w-0 rounded-xl border p-3.5 ${side.isActive ? (isBetter ? "border-green/40 bg-green-soft/20" : "border-line bg-surface") : "border-line bg-paper/60 opacity-70"}`}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {side.isActive ? (
          isBetter ? <span className="rounded bg-green-soft px-1.5 py-0.5 font-semibold text-green">合并后保留</span> : <span className="rounded bg-ink-soft px-1.5 py-0.5 font-medium text-muted">合并后并入</span>
        ) : (
          <span className="rounded bg-ink-soft px-1.5 py-0.5 font-medium text-muted">已并入 #{side.mergedInto}</span>
        )}
        <span className="rounded bg-ink-soft px-1.5 py-0.5 font-mono text-muted">#{side.id}</span>
        <span className="rounded border border-line px-1.5 py-0.5 font-mono text-faint">{side.locale === "zh" ? "中文" : "EN"}</span>
        {side.sources.map((s) => (
          <span key={s} className="rounded border border-line px-1.5 py-0.5 text-muted">{s}</span>
        ))}
      </div>
      <Link href={`/events/${side.slug}`} target="_blank" className="mt-2 block text-[15px] font-bold leading-snug hover:text-accent">
        {side.title}
      </Link>
      {side.titleAlt ? <div className="mt-0.5 text-[12.5px] text-muted">{side.titleAlt}</div> : null}
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
        <Cell label="主办方" value={side.organizer ?? "—"} />
        <Cell label="日期" value={side.startDate ? `${side.startDate}${side.endDate && side.endDate !== side.startDate ? ` → ${side.endDate}` : ""}` : "—"} />
        <Cell label="地点" value={`${side.mode === "online" ? "线上" : (side.city ?? side.country ?? "线下")} · ${side.mode}`} />
        <Cell label="奖金" value={side.prizeRaw ?? (side.prizeCny ? `¥${side.prizeCny.toLocaleString("en-US")}` : "—")} />
        <Cell label="来源数" value={String(side.sourceCount)} />
        <Cell label="完整度" value={side.quality !== null ? `${side.quality}/100` : "—"} />
      </dl>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] text-faint">{label}</dt>
      <dd className="truncate font-medium text-ink/90" title={value}>{value}</dd>
    </div>
  );
}

export function MergeQueue({ pending, resolved, stats }: { pending: CandidateView[]; resolved: CandidateView[]; stats: { pending: number; merged: number; rejected: number } }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | "scan" | null>(null);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  async function act(action: "merge" | "reject" | "reopen" | "scan", id?: number) {
    setBusy(action === "scan" ? "scan" : id ?? null);
    setError(null);
    try {
      const res = await fetch("/api/admin/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string; autoMerged?: number; candidatesAdded?: number };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      else if (action === "scan") setError(`扫描完成：自动合并 ${data.autoMerged ?? 0} 对，新增待审 ${data.candidatesAdded ?? 0} 对`);
      startTransition(() => router.refresh());
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-card border border-line bg-line">
        <Stat value={stats.pending} label="待人工判断" accent />
        <Stat value={stats.merged} label="已合并的重复记录" />
        <Stat value={stats.rejected} label="已标记为非重复" />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => act("scan")}
          disabled={busy === "scan"}
          className="inline-flex h-[36px] items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink disabled:opacity-60"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M20 11A8 8 0 1 0 18 16M20 4v7h-7" /></svg>
          {busy === "scan" ? "扫描中…" : "重新扫描全库"}
        </button>
        {error ? <span className="rounded-lg bg-ink-soft px-2.5 py-1 text-[12.5px] text-muted">{error}</span> : null}
      </div>

      {pending.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">队列已清空</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">当前没有需要人工判断的疑似重复。可以点「重新扫描全库」看看有没有新增。</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {pending.map((c) => (
            <article key={c.id} className="rounded-card border border-line bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] font-semibold text-ink">相似度 {Math.round(c.score * 100)}%</span>
                <span className="font-mono text-[11.5px] text-faint">标题 {Math.round(c.titleScore * 100)}%</span>
                {c.reasons.map((r) => (
                  <span key={r} className="rounded-md bg-ink-soft px-2 py-0.5 text-[11.5px] text-muted">{reasonLabel(r)}</span>
                ))}
                <span className="ml-auto font-mono text-[11px] text-faint">#{c.id}</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <SideCard side={c.a} other={c.b} />
                <SideCard side={c.b} other={c.a} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                <button
                  type="button"
                  onClick={() => act("merge", c.id)}
                  disabled={busy !== null}
                  className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60"
                >
                  {busy === c.id ? "处理中…" : "确认是同一场 · 合并"}
                </button>
                <button
                  type="button"
                  onClick={() => act("reject", c.id)}
                  disabled={busy !== null}
                  className="h-[36px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink disabled:opacity-60"
                >
                  不是重复
                </button>
                <span className="text-[12px] text-faint">合并后所有来源都会挂到保留的那一条下，旧链接自动跳转。</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Resolved history */}
      <section className="mt-10">
        <button type="button" onClick={() => setShowResolved((v) => !v)} className="flex items-center gap-2 text-[15px] font-bold">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className={`transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden><path d="m6 9 6 6 6-6" /></svg>
          已处理记录
          <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{resolved.length}</span>
        </button>
        {showResolved ? (
          resolved.length === 0 ? (
            <p className="mt-3 text-[13px] text-muted">还没有处理记录。</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {resolved.map((c) => (
                <li key={c.id} className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${c.decision === "merged" ? "bg-green-soft text-green" : "bg-ink-soft text-muted"}`}>{c.decision === "merged" ? "已合并" : "非重复"}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-muted">{c.a?.title ?? "?"}</span>
                      <span className="mx-1.5 text-faint">↔</span>
                      <span className="text-muted">{c.b?.title ?? "?"}</span>
                    </span>
                    {c.decision === "rejected" ? (
                      <button type="button" onClick={() => act("reopen", c.id)} disabled={busy !== null} className="shrink-0 rounded-lg border border-line px-2 py-1 text-[12px] font-medium hover:border-ink">
                        撤销
                      </button>
                    ) : null}
                    {c.decision === "merged" && c.a?.isActive ? <Link href={`/events/${c.a.slug}`} className="shrink-0 text-[12px] font-medium text-accent hover:underline">查看保留条目 →</Link> : null}
                    {c.decision === "merged" && !c.a?.isActive && c.b?.isActive ? <Link href={`/events/${c.b.slug}`} className="shrink-0 text-[12px] font-medium text-accent hover:underline">查看保留条目 →</Link> : null}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>
    </div>
  );
}

function Stat({ value, label, accent = false }: { value: number; label: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-4 py-4">
      <div className={`text-[28px] font-bold leading-none tracking-[-0.02em] ${accent ? "text-accent" : ""}`}>{value}</div>
      <div className="mt-1.5 text-[12.5px] text-muted">{label}</div>
    </div>
  );
}

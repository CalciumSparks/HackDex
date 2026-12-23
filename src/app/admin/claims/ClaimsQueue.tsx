"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface ClaimView {
  id: number;
  eventId: number;
  eventSlug: string | null;
  eventTitle: string;
  eventOrganizer: string | null;
  organizerName: string;
  contactEmail: string | null;
  role: string | null;
  evidenceUrl: string | null;
  message: string | null;
  createdAt: string;
}

export interface CorrectionView {
  id: number;
  eventId: number;
  eventSlug: string | null;
  eventTitle: string;
  field: string;
  fieldLabel: string;
  currentValue: string;
  suggestedValue: string;
  note: string | null;
  contact: string | null;
  createdAt: string;
}

export interface ResolvedView {
  kind: "claim" | "correction";
  id: number;
  eventSlug: string | null;
  eventTitle: string;
  status: string;
  summary: string;
  reviewerNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

type BusyKey = string;

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function EventLink({ slug, title }: { slug: string | null; title: string }) {
  if (!slug) return <span className="font-semibold text-ink">{title}</span>;
  return (
    <Link href={`/events/${slug}`} target="_blank" className="font-semibold text-ink hover:text-accent hover:underline">
      {title}
    </Link>
  );
}

export function ClaimsQueue({
  stats,
  pendingClaims,
  pendingCorrections,
  resolved,
}: {
  stats: { pendingClaims: number; pendingCorrections: number; approved: number; rejected: number };
  pendingClaims: ClaimView[];
  pendingCorrections: CorrectionView[];
  resolved: ResolvedView[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<BusyKey | null>(null);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<{ token: string; path: string; expires_at: string; organizer: string } | null>(null);

  async function act(action: "approve" | "reject" | "resolve" | "reopen", kind: "claim" | "correction", id: number) {
    const key = `${kind}:${id}:${action}`;
    setBusy(key);
    setError(null);
    try {
      const reviewer_note = notes[`${kind}:${id}`]?.trim() || undefined;
      const res = await fetch("/api/admin/claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, kind, id, reviewer_note }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string; organizer_token?: { token: string; path: string; expires_at: string } };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      if (data.ok && data.organizer_token) {
        setIssued({ ...data.organizer_token, organizer: "已通过认领的主办方" });
      }
      startTransition(() => router.refresh());
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  const noteKey = (kind: "claim" | "correction", id: number) => `${kind}:${id}`;
  const setNote = (kind: "claim" | "correction", id: number, v: string) => setNotes((n) => ({ ...n, [noteKey(kind, id)]: v }));

  const totalPending = stats.pendingClaims + stats.pendingCorrections;

  return (
    <div>
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-4">
        <Stat value={stats.pendingClaims} label="待审 · 主办方认领" accent={stats.pendingClaims > 0} />
        <Stat value={stats.pendingCorrections} label="待审 · 纠错" accent={stats.pendingCorrections > 0} />
        <Stat value={stats.approved} label="已通过 / 已采纳" />
        <Stat value={stats.rejected} label="已驳回" />
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}

      {issued ? (
        <div className="mt-4 rounded-card border-2 border-green/40 bg-green-soft/40 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[14px] font-bold text-ink">认领已通过 · 主办方自助编辑链接已签发</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">把下面的链接发给已核验的主办方（只显示这一次，服务端只保存哈希）。对方可在链接有效期内在自助后台修改标题、日期、截止时间、形式、地点、奖金、链接、资格、队伍规模和报名费——每次修改都会记入「最近变动」。</p>
            </div>
            <button type="button" onClick={() => setIssued(null)} className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-muted hover:text-ink">关闭</button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-ink px-3 py-2 font-mono text-[12px] text-white">{typeof window !== "undefined" ? window.location.origin : ""}{issued.path}</code>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}${issued.path}`;
                if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(url).catch(() => {});
              }}
              className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent"
            >
              复制链接
            </button>
            <a href={issued.path} target="_blank" rel="noreferrer" className="inline-flex h-[36px] items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink">打开自助后台</a>
          </div>
          <p className="mt-2 font-mono text-[11.5px] text-faint">有效期至 {issued.expires_at.slice(0, 10)} · 可在 /admin/organizer 查看或吊销</p>
        </div>
      ) : null}

      {totalPending === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">队列已清空</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">当前没有待处理的主办方认领或纠错。用户在赛事详情页提交后会出现在这里。</p>
        </div>
      ) : null}

      {/* Pending claims */}
      {pendingClaims.length > 0 ? (
        <section className="mt-8">
          <h2 className="flex items-center gap-2 text-[17px] font-bold">
            主办方认领
            <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{pendingClaims.length}</span>
          </h2>
          <div className="mt-3 space-y-4">
            {pendingClaims.map((c) => (
              <article key={`claim-${c.id}`} className="rounded-card border border-line bg-surface p-4">
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">认领</span>
                  <EventLink slug={c.eventSlug} title={c.eventTitle} />
                  {c.eventOrganizer ? <span className="text-[12px] text-faint">当前主办方：{c.eventOrganizer}</span> : null}
                  <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(c.createdAt)} · #{c.id}</span>
                </div>
                <dl className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-2">
                  <Cell label="认领方名称" value={c.organizerName} strong />
                  <Cell label="角色" value={c.role || "未填写"} />
                  <Cell label="联系邮箱" value={c.contactEmail || "未填写"} mono={!!c.contactEmail} />
                  <Cell label="赛事编号" value={`#${c.eventId}`} mono />
                </dl>
                {c.evidenceUrl ? (
                  <p className="mt-2 text-[13px]">
                    <span className="text-faint">证明材料：</span>
                    <a href={c.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline decoration-accent/30 hover:decoration-accent">
                      {hostOf(c.evidenceUrl)} ↗
                    </a>
                  </p>
                ) : (
                  <p className="mt-2 text-[13px] text-faint">未提供证明材料链接</p>
                )}
                {c.message ? <p className="mt-2 whitespace-pre-line rounded-xl bg-paper/70 px-3 py-2 text-[13px] leading-relaxed text-ink/90">{c.message}</p> : null}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                  <input
                    value={notes[noteKey("claim", c.id)] ?? ""}
                    onChange={(e) => setNote("claim", c.id, e.target.value)}
                    maxLength={500}
                    placeholder="审核备注（可选，仅内部可见）"
                    className="h-[36px] min-w-[200px] flex-1 rounded-xl border border-line bg-paper/60 px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface"
                  />
                  <button
                    type="button"
                    onClick={() => act("approve", "claim", c.id)}
                    disabled={busy !== null}
                    className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60"
                  >
                    {busy === `claim:${c.id}:approve` ? "处理中…" : "通过认领"}
                  </button>
                  <button
                    type="button"
                    onClick={() => act("reject", "claim", c.id)}
                    disabled={busy !== null}
                    className="h-[36px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink disabled:opacity-60"
                  >
                    驳回
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Pending corrections */}
      {pendingCorrections.length > 0 ? (
        <section className="mt-8">
          <h2 className="flex items-center gap-2 text-[17px] font-bold">
            纠错建议
            <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{pendingCorrections.length}</span>
          </h2>
          <div className="mt-3 space-y-4">
            {pendingCorrections.map((c) => (
              <article key={`corr-${c.id}`} className="rounded-card border border-line bg-surface p-4">
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-blue-soft px-1.5 py-0.5 text-[11px] font-semibold text-blue">纠错</span>
                  <EventLink slug={c.eventSlug} title={c.eventTitle} />
                  <span className="rounded-md bg-ink-soft px-2 py-0.5 text-[11.5px] text-muted">{c.fieldLabel}</span>
                  <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(c.createdAt)} · #{c.id}</span>
                </div>
                <div className="grid gap-2 text-[13px] md:grid-cols-2">
                  <div className="min-w-0 rounded-xl border border-line bg-paper/60 p-3">
                    <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">当前收录值</div>
                    <div className="mt-1 break-words text-ink/80">{c.currentValue || <span className="text-faint">（空 / 未注明）</span>}</div>
                  </div>
                  <div className="min-w-0 rounded-xl border border-green/40 bg-green-soft/30 p-3">
                    <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-green">建议更正为</div>
                    <div className="mt-1 break-words font-medium text-ink">{c.suggestedValue}</div>
                  </div>
                </div>
                {c.note ? <p className="mt-2 text-[13px] leading-relaxed text-muted">说明：{c.note}</p> : null}
                <p className="mt-1.5 text-[12.5px] text-faint">联系人：{c.contact || "未填写"}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                  <input
                    value={notes[noteKey("correction", c.id)] ?? ""}
                    onChange={(e) => setNote("correction", c.id, e.target.value)}
                    maxLength={500}
                    placeholder="审核备注（可选）"
                    className="h-[36px] min-w-[200px] flex-1 rounded-xl border border-line bg-paper/60 px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface"
                  />
                  <button
                    type="button"
                    onClick={() => act("resolve", "correction", c.id)}
                    disabled={busy !== null}
                    className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60"
                  >
                    {busy === `correction:${c.id}:resolve` ? "处理中…" : "采纳"}
                  </button>
                  <button
                    type="button"
                    onClick={() => act("reject", "correction", c.id)}
                    disabled={busy !== null}
                    className="h-[36px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink disabled:opacity-60"
                  >
                    驳回
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Resolved history */}
      <section className="mt-10">
        <button type="button" onClick={() => setShowResolved((v) => !v)} className="flex items-center gap-2 text-[15px] font-bold">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className={`transition-transform ${showResolved ? "rotate-180" : ""}`} aria-hidden>
            <path d="m6 9 6 6 6-6" />
          </svg>
          已处理记录
          <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{resolved.length}</span>
        </button>
        {showResolved ? (
          resolved.length === 0 ? (
            <p className="mt-3 text-[13px] text-muted">还没有处理记录。</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {resolved.map((r) => (
                <li key={`${r.kind}-${r.id}`} className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.status === "rejected" ? "bg-ink-soft text-muted" : "bg-green-soft text-green"}`}>
                      {r.status === "approved" ? "认领已通过" : r.status === "resolved" ? "纠错已采纳" : r.status === "rejected" ? "已驳回" : r.status}
                    </span>
                    <span className="rounded border border-line px-1.5 py-0.5 text-[11px] text-muted">{r.kind === "claim" ? "认领" : "纠错"}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-muted">{r.eventTitle}</span>
                      <span className="mx-1.5 text-faint">·</span>
                      <span className="text-muted">{r.summary}</span>
                    </span>
                    {r.eventSlug ? <Link href={`/events/${r.eventSlug}`} target="_blank" className="shrink-0 text-[12px] font-medium text-accent hover:underline">查看条目 →</Link> : null}
                    <button
                      type="button"
                      onClick={() => act("reopen", r.kind, r.id)}
                      disabled={busy !== null}
                      className="shrink-0 rounded-lg border border-line px-2 py-1 text-[12px] font-medium hover:border-ink disabled:opacity-60"
                    >
                      重新打开
                    </button>
                    <span className="shrink-0 font-mono text-[11px] text-faint">{r.reviewedAt ? fmtTime(r.reviewedAt) : "—"}</span>
                  </div>
                  {r.reviewerNote ? <p className="mt-1 text-[12px] text-faint">备注：{r.reviewerNote}</p> : null}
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

function Cell({ label, value, strong = false, mono = false }: { label: string; value: string; strong?: boolean; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-faint">{label}</dt>
      <dd className={`break-words text-ink/90 ${strong ? "font-semibold" : ""} ${mono ? "font-mono text-[12.5px]" : ""}`}>{value}</dd>
    </div>
  );
}

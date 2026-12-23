"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { MODE_LABELS, type Mode } from "@/lib/taxonomy";

export interface SubmissionItem {
  id: number;
  title: string;
  organizer: string | null;
  official_url: string | null;
  apply_url: string | null;
  mode: string | null;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  prize_raw: string | null;
  description: string | null;
  contact: string | null;
  submitter: string | null;
  status: string;
  event_id: number | null;
  fee_raw: string | null;
  email: string | null;
  user_id: number | null;
  reviewer_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface SubmissionEventRef {
  id: number;
  slug: string;
  title: string;
  is_active: number;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

type Status = "pending" | "approved" | "rejected" | "all";

export function SubmissionsAdmin({
  initialItems,
  initialStatus,
  initialCounts,
  initialEvents,
}: {
  initialItems: SubmissionItem[];
  initialStatus: Status;
  initialCounts: { pending: number; approved: number; rejected: number; all: number };
  initialEvents: SubmissionEventRef[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>(initialStatus);
  const [items, setItems] = useState(initialItems);
  const [counts, setCounts] = useState(initialCounts);
  const [events, setEvents] = useState(initialEvents);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [mergeTargets, setMergeTargets] = useState<Record<number, string>>({});

  const load = useCallback(async (st: Status) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/submissions?status=${st}&limit=100`, { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; items?: SubmissionItem[]; counts?: { pending: number; approved: number; rejected: number; all: number }; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "加载失败");
      else {
        setItems(data.items ?? []);
        if (data.counts) setCounts(data.counts);
      }
    } catch {
      setError("网络异常");
    } finally {
      setLoading(false);
    }
  }, []);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      return;
    }
    void load(status);
  }, [mounted, status, load]);

  async function act(s: SubmissionItem, action: "approve" | "reject" | "reopen") {
    setBusy(`${s.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = { action };
      if (action !== "reopen") body.reviewer_note = notes[s.id]?.trim() || undefined;
      if (action === "approve" && mergeTargets[s.id]?.trim()) body.merge_into = mergeTargets[s.id].trim();
      const res = await fetch(`/api/admin/submissions/${s.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json()) as { ok?: boolean; error?: string; event_id?: number; slug?: string; merged?: boolean };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "操作失败");
        return;
      }
      if (action === "approve") {
        setNotice(
          data.merged
            ? `投稿 #${s.id}「${s.title}」已通过并合并到赛事 #${data.event_id}${data.slug ? `（/events/${data.slug}）` : ""}`
            : `投稿 #${s.id}「${s.title}」已通过并创建为赛事 #${data.event_id}${data.slug ? `（/events/${data.slug}）` : ""}`,
        );
        setMergeTargets((m) => ({ ...m, [s.id]: "" }));
      } else if (action === "reject") {
        setNotice(`投稿 #${s.id}「${s.title}」已驳回`);
      } else {
        setNotice(`投稿 #${s.id} 已重新打开`);
      }
      void load(status);
      router.refresh();
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  const chip = (active: boolean) =>
    `h-[34px] rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"}`;
  const inputCls = "h-[36px] rounded-xl border border-line bg-paper/60 px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface";

  const eventById = new Map(events.map((e) => [e.id, e]));

  return (
    <div>
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-4">
        <div className="bg-surface px-4 py-4"><div className={`text-[28px] font-bold leading-none ${counts.pending > 0 ? "text-accent" : ""}`}>{counts.pending}</div><div className="mt-1.5 text-[12.5px] text-muted">待审核</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none text-green">{counts.approved}</div><div className="mt-1.5 text-[12.5px] text-muted">已通过</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{counts.rejected}</div><div className="mt-1.5 text-[12.5px] text-muted">已驳回</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{counts.all}</div><div className="mt-1.5 text-[12.5px] text-muted">全部投稿</div></div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {(["pending", "approved", "rejected", "all"] as Status[]).map((st) => (
          <button key={st} type="button" onClick={() => setStatus(st)} className={chip(status === st)}>
            {st === "pending" ? `待审核 ${counts.pending}` : st === "approved" ? `已通过 ${counts.approved}` : st === "rejected" ? `已驳回 ${counts.rejected}` : "全部"}
          </button>
        ))}
        <span className="ml-auto font-mono text-[11px] text-faint">{loading ? "加载中…" : `${items.length} 条`}</span>
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-green-soft px-3 py-2 text-[13px] font-medium text-green">{notice}</p> : null}

      {items.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">{loading ? "加载中…" : status === "pending" ? "投稿队列已清空" : "没有该状态的投稿"}</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">用户在 <Link href="/submit" className="text-accent hover:underline">/submit</Link> 提交的赛事会出现在这里。</p>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {items.map((s) => {
            const ev = s.event_id ? eventById.get(s.event_id) : undefined;
            return (
              <article key={s.id} className="rounded-card border border-line bg-surface p-4">
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${s.status === "approved" ? "bg-green-soft text-green" : s.status === "rejected" ? "bg-ink-soft text-muted" : "bg-accent-soft text-accent"}`}>
                    {s.status === "approved" ? "已通过" : s.status === "rejected" ? "已驳回" : "待审核"}
                  </span>
                  <h2 className="text-[15px] font-bold">{s.title}</h2>
                  <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(s.created_at)} · #{s.id}</span>
                </div>

                <dl className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
                  <Cell label="主办方" value={s.organizer || "未填写"} />
                  <Cell label="参与形式" value={s.mode ? MODE_LABELS[s.mode as Mode]?.zh ?? s.mode : "未填写"} />
                  <Cell label="城市 / 国家" value={s.city || "未填写"} />
                  <Cell label="开始 – 结束" value={`${s.start_date ?? "?"} → ${s.end_date ?? "?"}`} mono />
                  <Cell label="报名截止" value={s.reg_deadline ?? "未填写"} mono />
                  <Cell label="奖金" value={s.prize_raw || "未填写"} />
                  <Cell label="报名费用" value={s.fee_raw || "未填写"} />
                  <Cell label="提交人" value={s.submitter || "匿名"} />
                  <Cell label="联系邮箱" value={s.email || s.contact || "未填写"} mono />
                </dl>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                  {s.official_url ? <a href={s.official_url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline decoration-accent/30 hover:decoration-accent">官方链接 ↗</a> : null}
                  {s.apply_url ? <a href={s.apply_url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline decoration-accent/30 hover:decoration-accent">报名链接 ↗</a> : null}
                  {s.contact ? <span className="text-faint">联系人：{s.contact}</span> : null}
                </div>
                {s.description ? <p className="mt-2 whitespace-pre-line rounded-xl bg-paper/70 px-3 py-2 text-[13px] leading-relaxed text-ink/90">{s.description}</p> : null}

                {s.status === "approved" && s.event_id ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-green-soft/60 px-3 py-2 text-[12.5px] text-green">
                    <span>已关联赛事</span>
                    <span className="font-mono">#{s.event_id}</span>
                    {ev ? (
                      <Link href={`/events/${ev.slug}`} target="_blank" className="font-semibold underline">{ev.title} →</Link>
                    ) : (
                      <Link href={`/admin/events`} className="font-semibold underline">在赛事管理中查看 →</Link>
                    )}
                    {s.reviewed_at ? <span className="font-mono text-[11px] text-faint">审核于 {fmtTime(s.reviewed_at)}</span> : null}
                  </div>
                ) : null}
                {s.reviewer_note ? <p className="mt-1.5 text-[12px] text-faint">审核备注：{s.reviewer_note}</p> : null}

                {s.status === "pending" ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                    <input
                      value={notes[s.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [s.id]: e.target.value }))}
                      maxLength={500}
                      placeholder="审核备注（可选）"
                      className={`${inputCls} min-w-[160px] flex-1`}
                    />
                    <input
                      value={mergeTargets[s.id] ?? ""}
                      onChange={(e) => setMergeTargets((m) => ({ ...m, [s.id]: e.target.value }))}
                      list="admin-event-ids"
                      placeholder="合并到赛事 ID（留空则新建赛事）"
                      aria-label={`投稿 #${s.id} 合并目标赛事`}
                      className={`${inputCls} w-full sm:w-[240px]`}
                    />
                    <button type="button" disabled={busy !== null} onClick={() => void act(s, "approve")} className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60">
                      {busy === `${s.id}:approve` ? "处理中…" : mergeTargets[s.id]?.trim() ? "通过并合并" : "通过并新建赛事"}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => void act(s, "reject")} className="h-[36px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-accent hover:border-accent disabled:opacity-60">
                      {busy === `${s.id}:reject` ? "处理中…" : "驳回"}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                    {s.status !== "pending" ? (
                      <button type="button" disabled={busy !== null} onClick={() => void act(s, "reopen")} className="h-[36px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink disabled:opacity-60">
                        {busy === `${s.id}:reopen` ? "处理中…" : "重新打开"}
                      </button>
                    ) : null}
                    {s.status === "pending" ? null : null}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <datalist id="admin-event-ids">
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.title} (/{e.slug})
          </option>
        ))}
      </datalist>
    </div>
  );
}

function Cell({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-faint">{label}</dt>
      <dd className={`break-words text-ink/90 ${mono ? "font-mono text-[12.5px]" : ""}`}>{value}</dd>
    </div>
  );
}

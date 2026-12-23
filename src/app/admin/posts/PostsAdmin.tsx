"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface ReportItem {
  id: number;
  target_type: "team_post" | "project" | "comment";
  target_id: number;
  reason: string;
  reason_label: string;
  detail: string | null;
  reporter_key: string | null;
  status: string;
  created_at: string;
  resolved_at: string | null;
  target_title?: string | null;
  target_status?: string | null;
  target_preview?: string | null;
  target_link?: string | null;
}

export interface ContentItem {
  type: "team_post" | "project" | "comment";
  id: number;
  title: string;
  author: string | null;
  body: string | null;
  status: string;
  created_at: string;
  user_id: number | null;
  report_count: number;
  link: string | null;
  event_title?: string | null;
}

export interface ContentCounts {
  teamPosts: { open: number; closed: number; hidden: number };
  projects: { published: number; hidden: number };
  comments: { published: number; hidden: number };
}

const TYPE_LABEL: Record<string, string> = { team_post: "组队帖", project: "作品", comment: "评论" };
const STATUS_LABEL: Record<string, string> = {
  open: "开放中",
  closed: "已关闭",
  hidden: "已隐藏",
  published: "已发布",
  resolved: "已处理",
  dismissed: "已忽略",
  pending: "待处理",
};

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function statusChip(status: string): string {
  if (status === "hidden" || status === "dismissed") return "bg-ink-soft text-muted";
  if (status === "open" || status === "published" || status === "resolved") return "bg-green-soft text-green";
  if (status === "pending") return "bg-accent-soft text-accent";
  return "bg-ink-soft text-muted";
}

export function PostsAdmin({
  initialTab,
  initialReports,
  initialReportCounts,
  initialContent,
  initialContentCounts,
}: {
  initialTab: "reports" | "content";
  initialReports: ReportItem[];
  initialReportCounts: { pending: number; resolved: number; dismissed: number };
  initialContent: ContentItem[];
  initialContentCounts: ContentCounts;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"reports" | "content">(initialTab);

  // --- Reports ---
  const [reportStatus, setReportStatus] = useState<"pending" | "resolved" | "dismissed">("pending");
  const [reports, setReports] = useState(initialReports);
  const [reportCounts, setReportCounts] = useState(initialReportCounts);
  const [reportNotes, setReportNotes] = useState<Record<number, string>>({});

  // --- Content ---
  const [contentType, setContentType] = useState<"all" | "team_post" | "project" | "comment">("all");
  const [contentStatus, setContentStatus] = useState("all");
  const [contentQuery, setContentQuery] = useState("");
  const [content, setContent] = useState(initialContent);
  const [contentCounts, setContentCounts] = useState(initialContentCounts);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadReports = useCallback(async (st: "pending" | "resolved" | "dismissed") => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/reports?status=${st}&limit=100`, { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; items?: ReportItem[]; counts?: { pending: number; resolved: number; dismissed: number }; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "加载失败");
      else {
        setReports(data.items ?? []);
        if (data.counts) setReportCounts(data.counts);
      }
    } catch {
      setError("网络异常");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadContent = useCallback(async (type: string, status: string, q: string) => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ type, status, limit: "100" });
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/admin/content?${sp.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; items?: ContentItem[]; counts?: ContentCounts; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "加载失败");
      else {
        setContent(data.items ?? []);
        if (data.counts) setContentCounts(data.counts);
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
    if (tab === "reports") void loadReports(reportStatus);
    else {
      const t = setTimeout(() => void loadContent(contentType, contentStatus, contentQuery), 200);
      return () => clearTimeout(t);
    }
  }, [mounted, tab, reportStatus, contentType, contentStatus, contentQuery, loadReports, loadContent]);

  async function actReport(r: ReportItem, action: "hide" | "restore" | "delete" | "dismiss") {
    if (action === "delete" && !window.confirm(`确定彻底删除 ${TYPE_LABEL[r.target_type]} #${r.target_id} 吗？此操作不可恢复。`)) return;
    setBusy(`report:${r.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/reports/${r.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, note: reportNotes[r.id]?.trim() || undefined }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      else {
        setNotice(
          action === "hide" ? `已隐藏 ${TYPE_LABEL[r.target_type]} #${r.target_id}，举报 #${r.id} 标记为已处理`
          : action === "delete" ? `已删除 ${TYPE_LABEL[r.target_type]} #${r.target_id}，举报 #${r.id} 标记为已处理`
          : action === "restore" ? `已恢复 ${TYPE_LABEL[r.target_type]} #${r.target_id}`
          : `已忽略举报 #${r.id}`,
        );
        void loadReports(reportStatus);
        setContentCounts((c) => c);
        router.refresh();
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  async function actContent(c: ContentItem, action: "hide" | "restore" | "delete") {
    if (action === "delete" && !window.confirm(`确定彻底删除 ${TYPE_LABEL[c.type]} #${c.id}「${c.title}」吗？此操作不可恢复。`)) return;
    setBusy(`content:${c.type}:${c.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: c.type, id: c.id, action }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      else {
        setNotice(`${action === "hide" ? "已隐藏" : action === "restore" ? "已恢复" : "已删除"} ${TYPE_LABEL[c.type]} #${c.id}（${c.title}）`);
        void loadContent(contentType, contentStatus, contentQuery);
        router.refresh();
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  const chip = (active: boolean) =>
    `h-[32px] rounded-full border px-3 text-[12px] font-semibold transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"}`;
  const smallBtn = "rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink disabled:opacity-50";

  return (
    <div>
      {/* Tabs */}
      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-line pb-3">
        <button type="button" onClick={() => setTab("reports")} className={chip(tab === "reports")}>
          举报队列 {reportCounts.pending > 0 ? <span className={tab === "reports" ? "ml-1 rounded-full bg-accent px-1.5 font-mono text-[10.5px] text-white" : "ml-1 rounded-full bg-accent-soft px-1.5 font-mono text-[10.5px] text-accent"}>{reportCounts.pending}</span> : null}
        </button>
        <button type="button" onClick={() => setTab("content")} className={chip(tab === "content")}>
          内容管理
        </button>
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-green-soft px-3 py-2 text-[13px] font-medium text-green">{notice}</p> : null}

      {tab === "reports" ? (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["pending", "resolved", "dismissed"] as const).map((st) => (
              <button key={st} type="button" onClick={() => setReportStatus(st)} className={chip(reportStatus === st)}>
                {STATUS_LABEL[st]} {reportCounts[st]}
              </button>
            ))}
            <span className="ml-auto font-mono text-[11px] text-faint">{loading ? "加载中…" : `${reports.length} 条`}</span>
          </div>

          {reports.length === 0 ? (
            <div className="mt-5 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
              <h2 className="text-[17px] font-bold">{loading ? "加载中…" : reportStatus === "pending" ? "举报队列已清空" : "没有该状态的举报"}</h2>
              <p className="mt-1.5 text-[13.5px] text-muted">用户在组队帖、作品或评论上提交的举报会出现在这里。</p>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {reports.map((r) => (
                <article key={r.id} className="rounded-card border border-line bg-surface p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${statusChip(r.status)}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                    <span className="rounded bg-blue-soft px-1.5 py-0.5 text-[11px] font-semibold text-blue">{TYPE_LABEL[r.target_type]} #{r.target_id}</span>
                    <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">{r.reason_label}</span>
                    <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(r.created_at)} · 举报 #{r.id}</span>
                  </div>
                  <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="min-w-0 rounded-xl border border-line bg-paper/60 p-3">
                      <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">被举报内容</div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{r.target_title ?? "（内容已不存在）"}</span>
                        {r.target_status ? <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${statusChip(r.target_status)}`}>{STATUS_LABEL[r.target_status] ?? r.target_status}</span> : null}
                      </div>
                      {r.target_preview ? <p className="mt-1 break-words text-[12.5px] text-muted">{r.target_preview}</p> : null}
                      {r.target_link ? (
                        <Link href={r.target_link} target="_blank" className="mt-1.5 inline-block text-[12px] font-medium text-accent hover:underline">
                          查看原内容 →
                        </Link>
                      ) : null}
                    </div>
                    <div className="min-w-0 rounded-xl border border-line bg-paper/60 p-3">
                      <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">举报说明</div>
                      <p className="mt-1 whitespace-pre-line break-words text-[13px] text-ink/90">{r.detail || "（举报人未填写补充说明）"}</p>
                      <p className="mt-1.5 font-mono text-[11px] text-faint">举报人标识：{r.reporter_key || "匿名"}</p>
                      {r.resolved_at ? <p className="mt-1 font-mono text-[11px] text-faint">处理时间：{fmtTime(r.resolved_at)}</p> : null}
                    </div>
                  </div>
                  {r.status === "pending" ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                      <input
                        value={reportNotes[r.id] ?? ""}
                        onChange={(e) => setReportNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                        maxLength={500}
                        placeholder="处理备注（可选，写入审核记录）"
                        className="h-[36px] min-w-[180px] flex-1 rounded-xl border border-line bg-paper/60 px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface"
                      />
                      <button type="button" disabled={busy !== null} onClick={() => void actReport(r, "hide")} className="h-[36px] rounded-xl bg-ink px-3.5 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60">
                        {busy === `report:${r.id}:hide` ? "处理中…" : "隐藏内容"}
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => void actReport(r, "delete")} className="h-[36px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold text-accent hover:border-accent disabled:opacity-60">
                        删除内容
                      </button>
                      <button type="button" disabled={busy !== null} onClick={() => void actReport(r, "dismiss")} className="h-[36px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink disabled:opacity-60">
                        忽略举报
                      </button>
                    </div>
                  ) : r.status === "resolved" ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                      <button type="button" disabled={busy !== null} onClick={() => void actReport(r, "restore")} className="h-[36px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink disabled:opacity-60">
                        {busy === `report:${r.id}:restore` ? "处理中…" : "恢复内容"}
                      </button>
                      <span className="text-[12px] text-faint">恢复只会把内容重新设为可见，不会重新打开举报。</span>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4">
          {/* Content counts */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3">
            <div className="bg-surface px-4 py-3">
              <div className="font-mono text-[11px] text-faint">组队帖</div>
              <div className="mt-1 text-[13px] font-semibold">
                开放 {contentCounts.teamPosts.open} · 关闭 {contentCounts.teamPosts.closed} · <span className="text-accent">隐藏 {contentCounts.teamPosts.hidden}</span>
              </div>
            </div>
            <div className="bg-surface px-4 py-3">
              <div className="font-mono text-[11px] text-faint">作品</div>
              <div className="mt-1 text-[13px] font-semibold">
                已发布 {contentCounts.projects.published} · <span className="text-accent">隐藏 {contentCounts.projects.hidden}</span>
              </div>
            </div>
            <div className="bg-surface px-4 py-3">
              <div className="font-mono text-[11px] text-faint">评论</div>
              <div className="mt-1 text-[13px] font-semibold">
                已发布 {contentCounts.comments.published} · <span className="text-accent">隐藏 {contentCounts.comments.hidden}</span>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="flex flex-wrap gap-1.5">
              {(["all", "team_post", "project", "comment"] as const).map((t) => (
                <button key={t} type="button" onClick={() => setContentType(t)} className={chip(contentType === t)}>
                  {t === "all" ? "全部" : TYPE_LABEL[t]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto">
              <select
                value={contentStatus}
                onChange={(e) => setContentStatus(e.target.value)}
                aria-label="状态筛选"
                className="h-[34px] rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold outline-none focus:border-ink"
              >
                <option value="all">全部状态</option>
                <option value="open">开放中（组队帖）</option>
                <option value="closed">已关闭（组队帖）</option>
                <option value="published">已发布（作品 / 评论）</option>
                <option value="hidden">已隐藏</option>
              </select>
              <input
                type="search"
                value={contentQuery}
                onChange={(e) => setContentQuery(e.target.value)}
                placeholder="搜索作者 / 标题 / 内容…"
                aria-label="搜索内容"
                className="h-[34px] w-full max-w-[260px] rounded-xl border border-line bg-surface px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink"
              />
            </div>
          </div>

          {content.length === 0 ? (
            <div className="mt-5 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
              <h2 className="text-[17px] font-bold">{loading ? "加载中…" : "没有符合条件的内容"}</h2>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-[13px]">
                  <thead className="bg-paper/70 text-[11.5px] text-faint">
                    <tr>
                      <th className="px-3 py-2 font-medium">类型</th>
                      <th className="px-2 py-2 font-medium">内容</th>
                      <th className="px-2 py-2 font-medium">作者</th>
                      <th className="px-2 py-2 font-medium">状态</th>
                      <th className="px-2 py-2 font-medium">举报</th>
                      <th className="px-2 py-2 font-medium">时间</th>
                      <th className="px-3 py-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.map((c) => (
                      <tr key={`${c.type}:${c.id}`} className="border-t border-line/70 align-top">
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] font-semibold text-muted">{TYPE_LABEL[c.type]}</span>
                          <div className="mt-0.5 font-mono text-[11px] text-faint">#{c.id}</div>
                        </td>
                        <td className="max-w-[320px] px-2 py-2.5">
                          <div className="truncate font-semibold text-ink" title={c.title}>
                            {c.link ? (
                              <Link href={c.link} target="_blank" className="hover:text-accent hover:underline">
                                {c.title} ↗
                              </Link>
                            ) : (
                              c.title
                            )}
                          </div>
                          {c.body ? <div className="mt-0.5 line-clamp-2 text-[12px] text-muted">{c.body}</div> : null}
                        </td>
                        <td className="px-2 py-2.5 text-[12px] text-muted">
                          {c.author ?? "匿名"}
                          {c.user_id ? <div className="font-mono text-[10.5px] text-faint">uid {c.user_id}</div> : null}
                        </td>
                        <td className="px-2 py-2.5">
                          <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${statusChip(c.status)}`}>{STATUS_LABEL[c.status] ?? c.status}</span>
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[12px]">
                          {c.report_count > 0 ? <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">{c.report_count} 待处理</span> : <span className="text-faint">—</span>}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[11px] text-faint">{fmtTime(c.created_at)}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap justify-end gap-1">
                            {c.status === "hidden" ? (
                              <button type="button" disabled={busy !== null} onClick={() => void actContent(c, "restore")} className={smallBtn}>恢复</button>
                            ) : (
                              <button type="button" disabled={busy !== null} onClick={() => void actContent(c, "hide")} className={smallBtn}>隐藏</button>
                            )}
                            <button type="button" disabled={busy !== null} onClick={() => void actContent(c, "delete")} className={`${smallBtn} text-accent hover:border-accent`}>删除</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import type { AuditRow } from "@/lib/audit";

export interface OverviewData {
  counts: Record<string, number>;
  series: { day: string; changes: number; submissions: number }[];
  lastIngest: {
    id: number;
    started_at: string;
    finished_at: string | null;
    status: string | null;
    durationMs: number | null;
    sources: { sourceId: string; fetched: number; created: number; attached: number; updated: number; errors: number }[];
  } | null;
  coverage: { key: string; count: number; pct: number }[];
  sourceErrors: { id: string; name: string; last_status: string | null; last_error: string | null; last_run_at: string | null }[];
  recentAudit: AuditRow[];
  index: { total: number; live: number; zh: number; sources: number; cities: number; countries: number; lastIngestAt: string | null };
  gate: { mode: string; actor: string };
}

const COVERAGE_LABELS: Record<string, string> = {
  start_date: "开始日期",
  reg_deadline: "报名截止",
  organizer: "主办方",
  mode: "参与形式",
  place: "地点（城市 / 线上）",
  country: "国家",
  prize_cny: "奖金（折算人民币）",
  description: "赛事介绍",
  cover: "封面图",
  eligibility: "参赛资格",
  team: "队伍规模",
  coords: "经纬度",
  fee: "报名费",
};

const SERIES_HUE = "#257de0";

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function fmtDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

function shortDay(day: string): string {
  const [, m, d] = day.split("-");
  return `${+m}/${+d}`;
}

/** Single-hue 14-day column chart with per-bar hover readout + keyboard-accessible marks. */
function SeriesChart({ title, series, field, unit }: { title: string; series: { day: string; changes: number; submissions: number }[]; field: "changes" | "submissions"; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = series.map((p) => p[field]);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const peakIdx = values.lastIndexOf(max);
  const active = hover !== null ? series[hover] : null;

  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-bold">{title}</h3>
        <div className="font-mono text-[11.5px] text-faint">
          近 14 天合计 <span className="font-semibold text-ink">{total}</span> {unit}
          {active ? (
            <>
              {" · "}
              <span className="text-ink">
                {shortDay(active.day)}：{active[field]}
              </span>
            </>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex h-[96px] items-end gap-[3px]" role="img" aria-label={`${title}：近 14 天共 ${total} ${unit}，单日峰值 ${max}`} onMouseLeave={() => setHover(null)}>
        {series.map((p, i) => {
          const v = p[field];
          const h = v === 0 ? 0 : Math.max(3, Math.round((v / max) * 88));
          const isPeak = i === peakIdx && max > 0;
          const on = hover === i;
          return (
            <button
              key={p.day}
              type="button"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${p.day}：${v} ${unit}`}
              className="group flex h-full flex-1 cursor-default flex-col items-center justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className="w-full rounded-t-[4px] transition-opacity"
                style={{ height: `${h}px`, background: SERIES_HUE, opacity: on ? 1 : isPeak ? 0.95 : 0.82 }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-faint">
        <span>{shortDay(series[0]?.day ?? "")}</span>
        <span>{shortDay(series[Math.floor(series.length / 2)]?.day ?? "")}</span>
        <span>{shortDay(series[series.length - 1]?.day ?? "")}</span>
      </div>
    </div>
  );
}

export function OverviewClient({ data }: { data: OverviewData }) {
  const c = data.counts;
  const pendingTotal = (c.pendingSubmissions ?? 0) + (c.pendingReports ?? 0) + (c.pendingClaims ?? 0) + (c.pendingCorrections ?? 0) + (c.pendingMerges ?? 0);

  const kpis: { label: string; value: number; href?: string; accent?: boolean; sub?: string }[] = [
    { label: "有效赛事", value: c.activeEvents ?? 0, href: "/admin/events", sub: `进行 / 可报名 ${c.liveEvents ?? 0} · 7 天内截止 ${c.closing7 ?? 0}` },
    { label: "待处理总数", value: pendingTotal, href: "/admin/submissions", accent: pendingTotal > 0, sub: "投稿 · 举报 · 认领 · 重复" },
    { label: "投稿待审", value: c.pendingSubmissions ?? 0, href: "/admin/submissions", accent: (c.pendingSubmissions ?? 0) > 0 },
    { label: "举报待处理", value: c.pendingReports ?? 0, href: "/admin/posts", accent: (c.pendingReports ?? 0) > 0 },
    { label: "认领 / 纠错待审", value: (c.pendingClaims ?? 0) + (c.pendingCorrections ?? 0), href: "/admin/claims", accent: (c.pendingClaims ?? 0) + (c.pendingCorrections ?? 0) > 0 },
    { label: "疑似重复待审", value: c.pendingMerges ?? 0, href: "/admin/merge", accent: (c.pendingMerges ?? 0) > 0 },
    { label: "精选赛事", value: c.featured ?? 0, href: "/admin/events", sub: `已隐藏 ${c.inactiveEvents ?? 0} · 已合并 ${c.mergedEvents ?? 0}` },
    { label: "用户", value: c.users ?? 0, href: "/admin/users", sub: `管理员 ${c.admins ?? 0} · 封禁中 ${c.bannedUsers ?? 0}` },
  ];

  const queues: { label: string; value: number; href: string; desc: string }[] = [
    { label: "投稿审核", value: c.pendingSubmissions ?? 0, href: "/admin/submissions", desc: "用户提交的赛事，通过后自动建档或合并到已有赛事" },
    { label: "举报队列", value: c.pendingReports ?? 0, href: "/admin/posts", desc: "组队帖 / 作品 / 评论的举报" },
    { label: "主办方认领", value: c.pendingClaims ?? 0, href: "/admin/claims", desc: "认领通过后可签发主办方自助编辑链接" },
    { label: "纠错建议", value: c.pendingCorrections ?? 0, href: "/admin/claims", desc: "用户在赛事页提交的字段纠错" },
    { label: "疑似重复", value: c.pendingMerges ?? 0, href: "/admin/merge", desc: "跨源抓取后的重复候选对" },
  ];

  const community = [
    { label: "开放组队帖", value: c.openTeamPosts ?? 0, href: "/admin/posts?tab=content" },
    { label: "已隐藏组队帖", value: c.hiddenTeamPosts ?? 0, href: "/admin/posts?tab=content" },
    { label: "已发布作品", value: c.projects ?? 0, href: "/admin/posts?tab=content" },
    { label: "已隐藏作品", value: c.hiddenProjects ?? 0, href: "/admin/posts?tab=content" },
    { label: "已隐藏评论", value: c.hiddenComments ?? 0, href: "/admin/posts?tab=content" },
    { label: "启用数据源", value: c.sourcesEnabled ?? 0, href: "/sources", sub: `异常 ${c.sourcesWithErrors ?? 0}` },
  ];

  return (
    <div>
      {/* Pending alert strip */}
      {pendingTotal > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-card border border-accent/30 bg-accent-soft px-4 py-3 text-[13px]">
          <span className="font-semibold text-accent">有 {pendingTotal} 项待处理，建议按队列逐项清理。</span>
          <div className="flex flex-wrap gap-1.5">
            {queues
              .filter((q) => q.value > 0)
              .map((q) => (
                <Link key={q.label} href={q.href} className="rounded-full bg-surface px-2.5 py-1 text-[12px] font-semibold text-accent hover:bg-ink hover:text-white">
                  {q.label} {q.value}
                </Link>
              ))}
          </div>
        </div>
      ) : (
        <div className="mt-5 flex items-center gap-2 rounded-card border border-green/30 bg-green-soft px-4 py-3 text-[13px] font-medium text-green">所有待处理队列已清空。</div>
      )}

      {/* KPI cards */}
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-4">
        {kpis.map((k) => (
          <Link key={k.label} href={k.href ?? "/admin"} className="group bg-surface px-4 py-4 transition-colors hover:bg-paper/60">
            <div className="flex items-baseline justify-between gap-2">
              <div className={`text-[28px] font-bold leading-none tracking-[-0.02em] ${k.accent ? "text-accent" : "text-ink"}`}>{k.value}</div>
              <span className="text-[12px] text-faint opacity-0 transition-opacity group-hover:opacity-100">→</span>
            </div>
            <div className="mt-1.5 text-[12.5px] font-medium text-muted">{k.label}</div>
            {k.sub ? <div className="mt-1 text-[11.5px] leading-snug text-faint">{k.sub}</div> : null}
          </Link>
        ))}
      </div>

      {/* 14-day series */}
      <section className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[16px] font-bold">近 14 天动态</h2>
          <span className="font-mono text-[11px] text-faint">UTC 按日统计 · 单色柱状</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <SeriesChart title="赛事字段变更" series={data.series} field="changes" unit="条变更" />
          <SeriesChart title="用户投稿" series={data.series} field="submissions" unit="条投稿" />
        </div>
      </section>

      {/* Queues + community */}
      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="rounded-card border border-line bg-surface p-4">
          <h2 className="text-[15px] font-bold">待处理队列</h2>
          <ul className="mt-3 divide-y divide-line/70">
            {queues.map((q) => (
              <li key={q.label}>
                <Link href={q.href} className="flex items-center gap-3 py-2.5 hover:text-accent">
                  <span className={`flex h-7 w-10 shrink-0 items-center justify-center rounded-md font-mono text-[13px] font-semibold ${q.value > 0 ? "bg-accent-soft text-accent" : "bg-ink-soft text-faint"}`}>{q.value}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold">{q.label}</span>
                    <span className="block text-[12px] leading-snug text-faint">{q.desc}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-faint">→</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-line/70 pt-3">
            <h3 className="text-[13px] font-bold text-muted">社区内容</h3>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-3">
              {community.map((x) => (
                <Link key={x.label} href={x.href} className="flex items-baseline justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-paper/70">
                  <span className="truncate text-muted">{x.label}</span>
                  <span className="shrink-0 font-mono font-semibold text-ink">
                    {x.value}
                    {x.sub ? <span className="ml-1 font-normal text-faint">{x.sub}</span> : null}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <div className="space-y-4">
          {/* Last ingest */}
          <section className="rounded-card border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold">最近一次采集</h2>
              <Link href="/sources" className="text-[12px] font-medium text-accent hover:underline">
                数据源与核验 →
              </Link>
            </div>
            {data.lastIngest ? (
              <>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${data.lastIngest.status === "ok" ? "bg-green-soft text-green" : "bg-amber-soft text-amber"}`}>{data.lastIngest.status ?? "unknown"}</span>
                  <span className="font-mono text-[11.5px] text-faint">
                    #{data.lastIngest.id} · {fmtTime(data.lastIngest.started_at)} · 用时 {fmtDuration(data.lastIngest.durationMs)}
                  </span>
                </div>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[320px] text-left text-[12px]">
                    <thead className="text-[11px] text-faint">
                      <tr>
                        <th className="py-1 pr-2 font-medium">来源</th>
                        <th className="py-1 pr-2 text-right font-medium">抓取</th>
                        <th className="py-1 pr-2 text-right font-medium">新建</th>
                        <th className="py-1 pr-2 text-right font-medium">合并</th>
                        <th className="py-1 pr-2 text-right font-medium">更新</th>
                        <th className="py-1 text-right font-medium">错误</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      {data.lastIngest.sources.map((s) => (
                        <tr key={s.sourceId} className="border-t border-line/60">
                          <td className="py-1 pr-2 font-sans text-ink">{s.sourceId}</td>
                          <td className="py-1 pr-2 text-right">{s.fetched}</td>
                          <td className="py-1 pr-2 text-right">{s.created}</td>
                          <td className="py-1 pr-2 text-right">{s.attached}</td>
                          <td className="py-1 pr-2 text-right">{s.updated}</td>
                          <td className={`py-1 text-right ${s.errors > 0 ? "text-accent" : "text-faint"}`}>{s.errors}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="mt-2 text-[13px] text-muted">还没有采集记录。运行 <code className="font-mono text-[12px]">npm run ingest</code> 后这里会显示最近一次结果。</p>
            )}
            {data.sourceErrors.length > 0 ? (
              <div className="mt-3 rounded-lg bg-accent-soft px-2.5 py-2 text-[12px] text-accent">
                {data.sourceErrors.slice(0, 3).map((s) => (
                  <p key={s.id} className="truncate">
                    <span className="font-semibold">{s.id}</span>：{(s.last_error ?? "").slice(0, 120)}
                  </p>
                ))}
              </div>
            ) : null}
          </section>

          {/* Recent audit */}
          <section className="rounded-card border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold">最近操作</h2>
              <Link href="/admin/audit" className="text-[12px] font-medium text-accent hover:underline">
                全部审计日志 →
              </Link>
            </div>
            {data.recentAudit.length === 0 ? (
              <p className="mt-2 text-[13px] text-muted">还没有管理操作记录。</p>
            ) : (
              <ul className="mt-2 divide-y divide-line/60">
                {data.recentAudit.map((a) => (
                  <li key={a.id} className="flex items-baseline gap-2 py-1.5 text-[12.5px]">
                    <span className="shrink-0 rounded bg-ink-soft px-1.5 py-0.5 font-mono text-[11px] text-muted">{a.action}</span>
                    <span className="min-w-0 flex-1 truncate text-ink/85">
                      {a.actor_label ?? "系统"} · {a.target_type ?? ""}
                      {a.target_id ? ` #${a.target_id}` : ""}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-faint">{fmtTime(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Field coverage */}
      <section className="mt-6 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold">字段覆盖率（有效赛事 {c.activeEvents ?? 0} 场）</h2>
          <span className="font-mono text-[11px] text-faint">
            中文 {data.index.zh} 场 · 城市 {data.index.cities} · 国家 {data.index.countries}
          </span>
        </div>
        <div className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {data.coverage.map((row) => (
            <div key={row.key}>
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="text-muted">{COVERAGE_LABELS[row.key] ?? row.key}</span>
                <span className="font-mono text-[11.5px] text-faint">
                  <span className="font-semibold text-ink">{row.pct}%</span> · {row.count}
                </span>
              </div>
              <div className="mt-1 h-[6px] overflow-hidden rounded-full bg-ink-soft">
                <div className="h-full rounded-full" style={{ width: `${row.pct}%`, background: SERIES_HUE }} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

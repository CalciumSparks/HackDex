"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { TeamPostView } from "@/lib/community";

type Action = "close" | "reopen" | "delete";

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function TeamAdmin({
  posts,
  stats,
}: {
  posts: TeamPostView[];
  stats: { total: number; open: number; closed: number };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");
  const [query, setQuery] = useState("");

  const visible = posts.filter((p) => {
    if (filter !== "all" && p.status !== filter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.author_name.toLowerCase().includes(q) ||
      p.event_title.toLowerCase().includes(q) ||
      (p.looking_for ?? "").toLowerCase().includes(q) ||
      (p.message ?? "").toLowerCase().includes(q) ||
      (p.skills ?? "").toLowerCase().includes(q)
    );
  });

  async function act(action: Action, p: TeamPostView) {
    if (action === "delete" && !window.confirm(`确定删除 ${p.author_name} 的这条组队帖吗？此操作不可恢复。`)) return;
    setBusy(`${p.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id: p.id }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "操作失败");
      } else {
        setNotice(
          action === "close"
            ? `已关闭 #${p.id}（${p.author_name}）`
            : action === "reopen"
              ? `已重新打开 #${p.id}（${p.author_name}）`
              : `已删除 #${p.id}（${p.author_name}）`,
        );
        startTransition(() => router.refresh());
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  const chip = (active: boolean) =>
    `h-[34px] rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
      active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"
    }`;

  return (
    <div>
      <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-card border border-line bg-line">
        <Stat value={stats.open} label="开放中" accent={stats.open > 0} />
        <Stat value={stats.closed} label="已关闭" />
        <Stat value={stats.total} label="全部（最近 300 条）" />
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setFilter("all")} className={chip(filter === "all")}>
            全部 {stats.total}
          </button>
          <button type="button" onClick={() => setFilter("open")} className={chip(filter === "open")}>
            开放中 {stats.open}
          </button>
          <button type="button" onClick={() => setFilter("closed")} className={chip(filter === "closed")}>
            已关闭 {stats.closed}
          </button>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索昵称 / 赛事 / 内容…"
          aria-label="搜索组队帖"
          className="h-[40px] w-full rounded-xl border border-line bg-surface px-3 text-[14px] outline-none placeholder:text-faint focus:border-ink sm:ml-auto sm:max-w-[280px]"
        />
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-green-soft px-3 py-2 text-[13px] font-medium text-green">{notice}</p> : null}

      {visible.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">{posts.length === 0 ? "还没有组队帖" : "没有匹配的组队帖"}</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">
            {posts.length === 0 ? "用户在 /teams 或赛事组队页发布后会出现在这里。" : "试试切换筛选或更换关键词。"}
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3 pb-12">
          {visible.map((p) => {
            const isBusy = busy?.startsWith(`${p.id}:`);
            return (
              <li key={p.id} className="rounded-card border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11.5px] text-faint">#{p.id}</span>
                  <span className="text-[14px] font-bold text-ink">{p.author_name}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      p.status === "open" ? "bg-green-soft text-green" : "bg-ink-soft text-muted"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${p.status === "open" ? "bg-green" : "bg-faint"}`} aria-hidden />
                    {p.status === "open" ? "开放中" : "已关闭"}
                  </span>
                  <span className="font-mono text-[11px] text-faint">{fmtTime(p.created_at)}</span>
                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {p.status === "open" ? (
                      <button
                        type="button"
                        onClick={() => act("close", p)}
                        disabled={isBusy}
                        className="h-[32px] rounded-xl border border-line bg-surface px-3 text-[12.5px] font-semibold hover:border-ink disabled:opacity-60"
                      >
                        {busy === `${p.id}:close` ? "处理中…" : "关闭"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => act("reopen", p)}
                        disabled={isBusy}
                        className="h-[32px] rounded-xl border border-line bg-surface px-3 text-[12.5px] font-semibold hover:border-ink disabled:opacity-60"
                      >
                        {busy === `${p.id}:reopen` ? "处理中…" : "重新打开"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => act("delete", p)}
                      disabled={isBusy}
                      className="h-[32px] rounded-xl border border-accent/40 bg-accent-soft px-3 text-[12.5px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
                    >
                      {busy === `${p.id}:delete` ? "删除中…" : "删除"}
                    </button>
                  </div>
                </div>

                <div className="mt-2 text-[13px]">
                  <Link href={`/events/${p.event_slug}/team`} target="_blank" className="font-semibold text-ink hover:text-accent hover:underline">
                    {p.event_title}
                  </Link>
                  <span className="ml-2 font-mono text-[11px] text-faint">event_id={p.event_id}</span>
                </div>

                <dl className="mt-2 grid gap-x-4 gap-y-1 text-[13px] leading-relaxed sm:grid-cols-2">
                  {p.role ? (
                    <div>
                      <dt className="inline text-faint">角色：</dt>
                      <dd className="inline text-ink">{p.role}</dd>
                    </div>
                  ) : null}
                  {p.skills ? (
                    <div>
                      <dt className="inline text-faint">技能：</dt>
                      <dd className="inline text-ink">{p.skills}</dd>
                    </div>
                  ) : null}
                  {p.looking_for ? (
                    <div>
                      <dt className="inline text-faint">想找：</dt>
                      <dd className="inline text-ink">{p.looking_for}</dd>
                    </div>
                  ) : null}
                  {p.contact ? (
                    <div>
                      <dt className="inline text-faint">联系：</dt>
                      <dd className="inline break-all text-ink">{p.contact}</dd>
                    </div>
                  ) : null}
                </dl>
                {p.message ? <p className="mt-1.5 whitespace-pre-line break-words text-[13px] text-muted">{p.message}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ value, label, accent = false }: { value: number; label: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-4 py-3">
      <div className={`font-mono text-[24px] font-bold leading-none ${accent ? "text-accent" : "text-ink"}`}>{value}</div>
      <div className="mt-1 text-[12px] text-faint">{label}</div>
    </div>
  );
}

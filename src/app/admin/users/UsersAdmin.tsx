"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface AdminUserRow {
  id: number;
  handle: string;
  display_name: string;
  email: string | null;
  role: string;
  banned_until: string | null;
  created_at: string;
  last_seen_at: string | null;
  team_posts: number;
  projects: number;
  comments: number;
  submissions: number;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function isBannedToday(iso: string | null): boolean {
  return !!iso && Date.parse(iso) > Date.now();
}

export function UsersAdmin({
  initialItems,
  initialCounts,
  currentUserId,
}: {
  initialItems: AdminUserRow[];
  initialCounts: { total: number; admins: number; banned: number };
  currentUserId: number | null;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [counts, setCounts] = useState(initialCounts);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [banDays, setBanDays] = useState<Record<number, string>>({});

  const load = useCallback(async (q: string) => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/admin/users?${sp.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; items?: AdminUserRow[]; counts?: typeof initialCounts; error?: string };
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
    const t = setTimeout(() => void load(query), 250);
    return () => clearTimeout(t);
  }, [mounted, query, load]);

  async function act(u: AdminUserRow, action: "promote" | "demote" | "ban" | "unban") {
    if (action === "ban") {
      const days = Number(banDays[u.id] ?? "30") || 30;
      if (!window.confirm(`确定封禁 ${u.handle} ${days} 天吗？其所有登录会话会立即失效。`)) return;
    }
    if (action === "demote" && !window.confirm(`确定将 ${u.handle} 降级为普通用户吗？`)) return;
    setBusy(`${u.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = { action };
      if (action === "ban") body.days = Number(banDays[u.id] ?? "30") || 30;
      const res = await fetch(`/api/admin/users/${u.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json()) as { ok?: boolean; error?: string; banned_until?: string | null };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      else {
        setNotice(
          action === "promote" ? `已将 ${u.handle} 设为管理员`
          : action === "demote" ? `已将 ${u.handle} 降级为普通用户`
          : action === "ban" ? `已封禁 ${u.handle} 至 ${(data.banned_until ?? "").slice(0, 10)}，会话已吊销`
          : `已解除 ${u.handle} 的封禁`,
        );
        void load(query);
        router.refresh();
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-card border border-line bg-line">
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{counts.total}</div><div className="mt-1.5 text-[12.5px] text-muted">注册用户</div></div>
        <div className="bg-surface px-4 py-4"><div className="text-[28px] font-bold leading-none">{counts.admins}</div><div className="mt-1.5 text-[12.5px] text-muted">管理员</div></div>
        <div className="bg-surface px-4 py-4"><div className={`text-[28px] font-bold leading-none ${counts.banned > 0 ? "text-accent" : ""}`}>{counts.banned}</div><div className="mt-1.5 text-[12.5px] text-muted">封禁中</div></div>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索用户名 / 昵称 / 邮箱 / ID…"
          aria-label="搜索用户"
          className="h-[38px] w-full max-w-[360px] rounded-xl border border-line bg-surface px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-ink"
        />
        <span className="ml-auto font-mono text-[11px] text-faint">{loading ? "加载中…" : `${items.length} 条`}</span>
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-green-soft px-3 py-2 text-[13px] font-medium text-green">{notice}</p> : null}

      <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
        {items.length === 0 ? (
          <div className="px-5 py-12 text-center text-[13.5px] text-muted">{loading ? "加载中…" : "没有符合条件的用户。"}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[13px]">
              <thead className="bg-paper/70 text-[11.5px] text-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">ID</th>
                  <th className="px-2 py-2 font-medium">用户</th>
                  <th className="px-2 py-2 font-medium">邮箱</th>
                  <th className="px-2 py-2 font-medium">角色</th>
                  <th className="px-2 py-2 font-medium">状态</th>
                  <th className="px-2 py-2 font-medium">注册 / 最近活跃</th>
                  <th className="px-2 py-2 font-medium">内容</th>
                  <th className="px-3 py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => {
                  const banned = isBannedToday(u.banned_until);
                  const self = currentUserId !== null && currentUserId === u.id;
                  return (
                    <tr key={u.id} className="border-t border-line/70 align-top">
                      <td className="px-3 py-2.5 font-mono text-[12px] text-faint">{u.id}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <Link href={`/u/${u.handle}`} target="_blank" className="font-semibold text-ink hover:text-accent hover:underline">
                            {u.display_name}
                          </Link>
                          {self ? <span className="rounded bg-blue-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-blue">我</span> : null}
                        </div>
                        <div className="font-mono text-[11px] text-faint">@{u.handle}</div>
                      </td>
                      <td className="px-2 py-2.5 font-mono text-[11.5px] text-muted">{u.email ?? "—"}</td>
                      <td className="px-2 py-2.5">
                        {u.role === "admin" ? <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">管理员</span> : <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] text-muted">用户</span>}
                      </td>
                      <td className="px-2 py-2.5">
                        {banned ? (
                          <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent" title={u.banned_until ?? ""}>
                            封禁至 {(u.banned_until ?? "").slice(0, 10)}
                          </span>
                        ) : u.banned_until ? (
                          <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] text-muted" title={`已过期：${u.banned_until}`}>
                            封禁已到期
                          </span>
                        ) : (
                          <span className="rounded bg-green-soft px-1.5 py-0.5 text-[11px] font-semibold text-green">正常</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 font-mono text-[11px] text-faint">
                        <div>{fmtTime(u.created_at)}</div>
                        <div>活跃 {fmtTime(u.last_seen_at)}</div>
                      </td>
                      <td className="px-2 py-2.5 font-mono text-[11px] text-muted">
                        帖 {u.team_posts} · 品 {u.projects} · 评 {u.comments} · 投 {u.submissions}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap justify-end gap-1">
                          {u.role === "admin" ? (
                            <button type="button" disabled={busy !== null || self} title={self ? "不能降级自己" : undefined} onClick={() => void act(u, "demote")} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink disabled:opacity-40">
                              降级
                            </button>
                          ) : (
                            <button type="button" disabled={busy !== null} onClick={() => void act(u, "promote")} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink disabled:opacity-40">
                              设为管理员
                            </button>
                          )}
                          {banned ? (
                            <button type="button" disabled={busy !== null} onClick={() => void act(u, "unban")} className="rounded-lg bg-ink px-2 py-1 text-[11.5px] font-medium text-white hover:bg-accent disabled:opacity-40">
                              解除封禁
                            </button>
                          ) : (
                            <>
                              <select
                                value={banDays[u.id] ?? "30"}
                                onChange={(e) => setBanDays((d) => ({ ...d, [u.id]: e.target.value }))}
                                aria-label={`封禁 ${u.handle} 的时长`}
                                disabled={self}
                                className="h-[28px] rounded-lg border border-line bg-surface px-1.5 text-[11.5px] outline-none focus:border-ink disabled:opacity-40"
                              >
                                <option value="7">7 天</option>
                                <option value="30">30 天</option>
                                <option value="90">90 天</option>
                                <option value="365">1 年</option>
                              </select>
                              <button type="button" disabled={busy !== null || self} title={self ? "不能封禁自己" : undefined} onClick={() => void act(u, "ban")} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium text-accent hover:border-accent disabled:opacity-40">
                                封禁
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-faint">不能降级 / 封禁自己，也不能降级或封禁最后一个管理员。封禁会立即吊销该用户的全部登录会话。</p>
    </div>
  );
}

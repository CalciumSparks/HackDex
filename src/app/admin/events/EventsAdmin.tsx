"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CATEGORIES, ELIGIBILITY_LABELS, MODE_LABELS, type EligibilityKey, type Mode } from "@/lib/taxonomy";
import type { AdminEventListItem } from "./types";

interface EventDetail {
  id: number;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  organizer: string | null;
  mode: string;
  city: string | null;
  city_en: string | null;
  country: string | null;
  country_code: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  official_url: string | null;
  apply_url: string | null;
  prize_raw: string | null;
  prize_cny: number | null;
  eligibility_raw: string | null;
  team_raw: string | null;
  team_min: number | null;
  team_max: number | null;
  fee_raw: string | null;
  fee_amount: number | null;
  fee_currency: string | null;
  cost: string;
  featured: number;
  curated_note: string | null;
  is_active: number;
  manual_override: number;
  verified_by: string | null;
  last_verified_at: string | null;
  quality_score: number | null;
  source_count: number;
  created_at: string;
  updated_at: string;
}

interface ChangeRow {
  id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

interface SourceRow {
  source_id: string;
  source_name: string | null;
  external_id: string;
  source_url: string;
  title: string;
  is_active: number;
  last_seen_at: string;
}

interface EditForm {
  title: string;
  organizer: string;
  start_date: string;
  end_date: string;
  reg_deadline: string;
  mode: string;
  city: string;
  prize_raw: string;
  official_url: string;
  apply_url: string;
  description: string;
  fee_raw: string;
  curated_note: string;
  featured: boolean;
  categories: string[];
  eligibility: string[];
  tags: string;
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

function feeText(ev: Pick<AdminEventListItem, "cost" | "fee_raw" | "fee_amount" | "fee_currency">): string {
  if (ev.fee_raw) return ev.fee_raw;
  if (ev.cost === "free") return "免费";
  if (ev.cost === "paid") return ev.fee_amount != null && ev.fee_currency ? `${ev.fee_currency} ${ev.fee_amount}` : "收费";
  return "—";
}

function toForm(ev: EventDetail): EditForm {
  return {
    title: ev.title ?? "",
    organizer: ev.organizer ?? "",
    start_date: ev.start_date ?? "",
    end_date: ev.end_date ?? "",
    reg_deadline: ev.reg_deadline ? ev.reg_deadline.slice(0, 10) : "",
    mode: ev.mode ?? "unknown",
    city: ev.city ?? "",
    prize_raw: ev.prize_raw ?? "",
    official_url: ev.official_url ?? "",
    apply_url: ev.apply_url ?? "",
    description: ev.description ?? "",
    fee_raw: ev.fee_raw ?? (ev.cost === "free" ? "免费" : ev.cost === "paid" && ev.fee_amount != null ? `${ev.fee_amount} ${ev.fee_currency ?? ""}`.trim() : ""),
    curated_note: ev.curated_note ?? "",
    featured: !!ev.featured,
    categories: [],
    eligibility: [],
    tags: "",
  };
}

const EMPTY_CREATE = {
  title: "",
  organizer: "",
  official_url: "",
  apply_url: "",
  start_date: "",
  end_date: "",
  reg_deadline: "",
  mode: "online",
  city: "",
  prize_raw: "",
  description: "",
  category: "ai",
  fee_raw: "",
};

export function EventsAdmin({ initialItems, initialTotal }: { initialItems: AdminEventListItem[]; initialTotal: number }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [status, setStatus] = useState<"active" | "all" | "inactive">("active");
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [create, setCreate] = useState(EMPTY_CREATE);
  const [creating, setCreating] = useState(false);
  const [createErrors, setCreateErrors] = useState<string[]>([]);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ event: EventDetail; categories: string[]; eligibility: string[]; tags: string[]; changes: ChangeRow[]; sources: SourceRow[]; submissions: { id: number; title: string; status: string; submitter: string | null }[] } | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [editErrors, setEditErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (query.trim()) sp.set("q", query.trim());
      sp.set("status", status);
      if (featuredOnly) sp.set("featured", "1");
      sp.set("limit", "60");
      const res = await fetch(`/api/admin/events?${sp.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as { ok: boolean; items?: AdminEventListItem[]; total?: number; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "加载失败");
      else {
        setItems(data.items ?? []);
        setTotal(data.total ?? 0);
      }
    } catch {
      setError("网络异常");
    } finally {
      setLoading(false);
    }
  }, [query, status, featuredOnly]);

  // Debounced reload when filters change (skip the first render — server already provided data).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [mounted, load]);

  async function openDetail(id: number) {
    setSelectedId(id);
    setLoadingDetail(true);
    setEditErrors([]);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/events/${id}`, { cache: "no-store" });
      const data = (await res.json()) as { ok: boolean; error?: string; event?: EventDetail; categories?: string[]; eligibility?: string[]; tags?: string[]; changes?: ChangeRow[]; sources?: SourceRow[]; submissions?: { id: number; title: string; status: string; submitter: string | null }[] };
      if (!res.ok || !data.ok || !data.event) {
        setError(data.error ?? "加载赛事详情失败");
        return;
      }
      setDetail({ event: data.event, categories: data.categories ?? [], eligibility: data.eligibility ?? [], tags: data.tags ?? [], changes: data.changes ?? [], sources: data.sources ?? [], submissions: data.submissions ?? [] });
      const f = toForm(data.event);
      f.categories = data.categories ?? [];
      f.eligibility = data.eligibility ?? [];
      f.tags = (data.tags ?? []).join(", ");
      setForm(f);
    } catch {
      setError("网络异常");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function rowAction(ev: AdminEventListItem, action: "feature" | "unfeature" | "restore" | "refresh" | "reindex") {
    setBusy(`${ev.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/events/${ev.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "操作失败");
      else {
        setNotice(
          action === "feature" ? `已设为精选：#${ev.id} ${ev.title}`
          : action === "unfeature" ? `已取消精选：#${ev.id} ${ev.title}`
          : action === "restore" ? `已恢复上架：#${ev.id} ${ev.title}`
          : action === "refresh" ? `已从来源重新合并：#${ev.id} ${ev.title}`
          : `已重建全部搜索索引`,
        );
        if (selectedId === ev.id) void openDetail(ev.id);
        void load();
        router.refresh();
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  async function hide(ev: AdminEventListItem) {
    if (!window.confirm(`确定隐藏赛事 #${ev.id}「${ev.title}」？\n隐藏后它将从搜索和列表中消失，可在「已隐藏」状态里恢复。`)) return;
    setBusy(`${ev.id}:hide`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/events/${ev.id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) setError(data.error ?? "隐藏失败");
      else {
        setNotice(`已隐藏 #${ev.id} ${ev.title}`);
        if (selectedId === ev.id) void openDetail(ev.id);
        void load();
        router.refresh();
      }
    } catch {
      setError("网络异常");
    } finally {
      setBusy(null);
    }
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateErrors([]);
    setError(null);
    try {
      const res = await fetch("/api/admin/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", ...create }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: number; slug?: string; error?: string; errors?: string[]; warnings?: string[] };
      if (!res.ok || !data.ok) {
        setCreateErrors(data.errors?.length ? data.errors : [data.error ?? "创建失败"]);
        return;
      }
      setNotice(`已创建赛事 #${data.id}${data.slug ? ` · /events/${data.slug}` : ""}${data.warnings?.length ? `（${data.warnings.join("；")}）` : ""}`);
      setCreate(EMPTY_CREATE);
      setShowCreate(false);
      if (data.id) void openDetail(data.id);
      void load();
      router.refresh();
    } catch {
      setCreateErrors(["网络异常"]);
    } finally {
      setCreating(false);
    }
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || !selectedId) return;
    setSaving(true);
    setEditErrors([]);
    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        organizer: form.organizer,
        start_date: form.start_date,
        end_date: form.end_date,
        reg_deadline: form.reg_deadline,
        mode: form.mode,
        city: form.city,
        prize_raw: form.prize_raw,
        official_url: form.official_url,
        apply_url: form.apply_url,
        description: form.description,
        fee_raw: form.fee_raw,
        curated_note: form.curated_note,
        featured: form.featured,
        categories: form.categories,
        eligibility: form.eligibility,
        tags: form.tags.split(/[,，\n]/).map((t) => t.trim()).filter(Boolean),
      };
      const res = await fetch(`/api/admin/events/${selectedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; applied?: string[]; errors?: string[]; error?: string };
      if (res.ok && data.ok) {
        setNotice(`已保存 #${selectedId}：更新 ${data.applied?.length ?? 0} 个字段（${(data.applied ?? []).join("、") || "无变化"}）`);
        void openDetail(selectedId);
        void load();
        router.refresh();
      } else if (data.errors?.length) {
        setEditErrors(data.errors);
        if (data.applied?.length) {
          void openDetail(selectedId);
          void load();
        }
      } else {
        setEditErrors([data.error ?? "保存失败"]);
      }
    } catch {
      setEditErrors(["网络异常"]);
    } finally {
      setSaving(false);
    }
  }

  const field = "h-[36px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface";
  const label = "text-[11.5px] font-medium text-muted";
  const chip = (active: boolean) =>
    `h-[34px] rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"}`;

  return (
    <div>
      {error ? <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl bg-green-soft px-3 py-2 text-[13px] font-medium text-green">{notice}</p> : null}

      {/* Toolbar */}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setStatus("active")} className={chip(status === "active")}>上架中</button>
          <button type="button" onClick={() => setStatus("all")} className={chip(status === "all")}>全部</button>
          <button type="button" onClick={() => setStatus("inactive")} className={chip(status === "inactive")}>已隐藏</button>
          <button type="button" onClick={() => setFeaturedOnly((v) => !v)} className={chip(featuredOnly)}>★ 仅精选</button>
        </div>
        <div className="flex flex-1 items-center gap-2 sm:justify-end">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题 / 主办方 / 城市 / ID…"
            aria-label="搜索赛事"
            className="h-[38px] w-full max-w-[300px] rounded-xl border border-line bg-surface px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-ink"
          />
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="h-[38px] shrink-0 rounded-xl bg-ink px-3.5 text-[13px] font-semibold text-white hover:bg-accent">
            {showCreate ? "收起" : "＋ 新建赛事"}
          </button>
        </div>
      </div>
      <div className="mt-1.5 font-mono text-[11px] text-faint">
        {loading ? "加载中…" : `共 ${total} 条`} · 点击行可编辑全部字段
      </div>

      {/* Create form */}
      {showCreate ? (
        <form onSubmit={submitCreate} className="mt-3 rounded-card border border-line bg-surface p-4">
          <h2 className="text-[15px] font-bold">新建赛事（人工补录）</h2>
          <p className="mt-1 text-[12.5px] text-muted">以来源 <code className="font-mono text-[11.5px]">manual</code>（信任权重 1.0）建档，并设置 manual_override，后续自动采集不会覆盖人工字段。</p>
          {createErrors.length > 0 ? <ul className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-[12.5px] text-accent">{createErrors.map((err) => <li key={err}>· {err}</li>)}</ul> : null}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className={label}>赛事名称 *</span><input className={`${field} mt-1`} value={create.title} onChange={(e) => setCreate({ ...create, title: e.target.value })} maxLength={180} required placeholder="例如：2027 春季 AI Agent 黑客松" /></label>
            <label className="block"><span className={label}>主办方</span><input className={`${field} mt-1`} value={create.organizer} onChange={(e) => setCreate({ ...create, organizer: e.target.value })} maxLength={120} /></label>
            <label className="block"><span className={label}>参与形式</span>
              <select className={`${field} mt-1`} value={create.mode} onChange={(e) => setCreate({ ...create, mode: e.target.value })}>
                {(["online", "offline", "hybrid", "unknown"] as Mode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m].zh}</option>)}
              </select>
            </label>
            <label className="block"><span className={label}>开始日期</span><input type="date" className={`${field} mt-1`} value={create.start_date} onChange={(e) => setCreate({ ...create, start_date: e.target.value })} /></label>
            <label className="block"><span className={label}>结束日期</span><input type="date" className={`${field} mt-1`} value={create.end_date} onChange={(e) => setCreate({ ...create, end_date: e.target.value })} /></label>
            <label className="block"><span className={label}>报名截止日期</span><input type="date" className={`${field} mt-1`} value={create.reg_deadline} onChange={(e) => setCreate({ ...create, reg_deadline: e.target.value })} /></label>
            <label className="block"><span className={label}>城市（中文或英文）</span><input className={`${field} mt-1`} value={create.city} onChange={(e) => setCreate({ ...create, city: e.target.value })} maxLength={60} placeholder="上海 / 线上活动留空" /></label>
            <label className="block"><span className={label}>官方链接</span><input className={`${field} mt-1`} value={create.official_url} onChange={(e) => setCreate({ ...create, official_url: e.target.value })} placeholder="https://…" /></label>
            <label className="block"><span className={label}>报名链接</span><input className={`${field} mt-1`} value={create.apply_url} onChange={(e) => setCreate({ ...create, apply_url: e.target.value })} placeholder="https://…" /></label>
            <label className="block"><span className={label}>奖金说明</span><input className={`${field} mt-1`} value={create.prize_raw} onChange={(e) => setCreate({ ...create, prize_raw: e.target.value })} maxLength={200} placeholder="总奖池 10 万元" /></label>
            <label className="block"><span className={label}>报名费用</span><input className={`${field} mt-1`} value={create.fee_raw} onChange={(e) => setCreate({ ...create, fee_raw: e.target.value })} maxLength={120} placeholder="免费 / ¥50 / S$68" /></label>
            <label className="block"><span className={label}>主赛道</span>
              <select className={`${field} mt-1`} value={create.category} onChange={(e) => setCreate({ ...create, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.zh}</option>)}
              </select>
            </label>
            <label className="block sm:col-span-2"><span className={label}>赛事介绍</span><textarea className="mt-1 min-h-[84px] w-full rounded-xl border border-line bg-paper/60 px-3 py-2 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" value={create.description} onChange={(e) => setCreate({ ...create, description: e.target.value })} maxLength={6000} /></label>
          </div>
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={creating} className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60">{creating ? "创建中…" : "创建赛事"}</button>
            <button type="button" onClick={() => { setShowCreate(false); setCreateErrors([]); }} className="h-[38px] rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink">取消</button>
          </div>
        </form>
      ) : null}

      {/* List + edit panel */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <div className="min-w-0 overflow-hidden rounded-card border border-line bg-surface">
          {items.length === 0 ? (
            <div className="px-5 py-12 text-center text-[13.5px] text-muted">{loading ? "加载中…" : "没有符合条件的赛事。"}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-[13px]">
                <thead className="bg-paper/70 text-[11.5px] text-faint">
                  <tr>
                    <th className="px-3 py-2 font-medium">赛事</th>
                    <th className="px-2 py-2 font-medium">状态</th>
                    <th className="px-2 py-2 font-medium">来源</th>
                    <th className="px-2 py-2 font-medium">开始</th>
                    <th className="px-2 py-2 font-medium">报名费</th>
                    <th className="px-3 py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((ev) => {
                    const selected = selectedId === ev.id;
                    return (
                      <tr key={ev.id} className={`border-t border-line/70 align-top ${selected ? "bg-blue-soft/40" : "hover:bg-paper/50"}`}>
                        <td className="px-3 py-2.5">
                          <button type="button" onClick={() => void openDetail(ev.id)} className="block max-w-[300px] text-left">
                            <span className="flex items-center gap-1.5">
                              {ev.featured ? <span className="text-amber" aria-label="精选">★</span> : null}
                              <span className="font-semibold text-ink hover:text-accent">{ev.title}</span>
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-[11px] text-faint">#{ev.id} · {ev.slug}{ev.organizer ? ` · ${ev.organizer}` : ""}</span>
                          </button>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {ev.is_active ? <span className="rounded bg-green-soft px-1.5 py-0.5 text-[11px] font-semibold text-green">上架</span> : <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] font-semibold text-muted">已隐藏</span>}
                            {ev.manual_override ? <span className="rounded bg-blue-soft px-1.5 py-0.5 text-[11px] font-semibold text-blue">人工</span> : null}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[12px] text-muted">{ev.source_count}<span className="hidden text-faint lg:inline"> · {(ev.sources ?? "—").slice(0, 20)}</span></td>
                        <td className="px-2 py-2.5 font-mono text-[11.5px] text-muted">{ev.start_date ?? "—"}</td>
                        <td className="px-2 py-2.5 text-[11.5px] text-muted"><span className="line-clamp-2 max-w-[90px]">{feeText(ev)}</span></td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap justify-end gap-1">
                            <Link href={`/events/${ev.slug}`} target="_blank" className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink">查看</Link>
                            <button type="button" disabled={busy !== null} onClick={() => void rowAction(ev, ev.featured ? "unfeature" : "feature")} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink disabled:opacity-50">{ev.featured ? "取消精选" : "精选"}</button>
                            {ev.is_active ? (
                              <button type="button" disabled={busy !== null} onClick={() => void hide(ev)} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium text-accent hover:border-accent disabled:opacity-50">隐藏</button>
                            ) : (
                              <button type="button" disabled={busy !== null} onClick={() => void rowAction(ev, "restore")} className="rounded-lg bg-ink px-2 py-1 text-[11.5px] font-medium text-white hover:bg-accent disabled:opacity-50">恢复</button>
                            )}
                            <button type="button" disabled={busy !== null} onClick={() => void rowAction(ev, "refresh")} className="rounded-lg border border-line px-2 py-1 text-[11.5px] font-medium hover:border-ink disabled:opacity-50">刷新</button>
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

        {/* Edit panel */}
        <aside className="min-w-0">
          {selectedId === null ? (
            <div className="rounded-card border border-dashed border-line-strong bg-surface/60 px-5 py-10 text-center text-[13px] text-muted">在左侧选择一场赛事，即可查看来源、变更记录并编辑字段。</div>
          ) : loadingDetail && !detail ? (
            <div className="rounded-card border border-line bg-surface px-5 py-10 text-center text-[13px] text-muted">加载中…</div>
          ) : detail && form ? (
            <div className="rounded-card border border-line bg-surface">
              <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] text-faint">#{detail.event.id} · {detail.event.slug}</div>
                  <div className="truncate text-[14px] font-bold">{detail.event.title}</div>
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                    {detail.event.is_active ? <span className="rounded bg-green-soft px-1.5 py-0.5 font-semibold text-green">上架</span> : <span className="rounded bg-ink-soft px-1.5 py-0.5 font-semibold text-muted">已隐藏</span>}
                    {detail.event.manual_override ? <span className="rounded bg-blue-soft px-1.5 py-0.5 font-semibold text-blue">manual_override</span> : null}
                    <span className="rounded bg-ink-soft px-1.5 py-0.5 font-mono text-muted">质量 {detail.event.quality_score ?? "—"}</span>
                    <span className="rounded bg-ink-soft px-1.5 py-0.5 font-mono text-muted">来源 {detail.sources.filter((s) => s.is_active).length}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Link href={`/events/${detail.event.slug}`} target="_blank" className="text-[12px] font-medium text-accent hover:underline">打开页面 ↗</Link>
                  <button type="button" onClick={() => { setSelectedId(null); setDetail(null); setForm(null); }} className="text-[12px] text-faint hover:text-ink">关闭</button>
                </div>
              </div>

              <form onSubmit={saveEdit} className="px-4 py-3">
                {editErrors.length > 0 ? <ul className="mb-3 rounded-lg bg-accent-soft px-3 py-2 text-[12.5px] text-accent">{editErrors.map((err) => <li key={err}>· {err}</li>)}</ul> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block sm:col-span-2"><span className={label}>赛事名称</span><input className={`${field} mt-1`} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={180} /></label>
                  <label className="block"><span className={label}>主办方</span><input className={`${field} mt-1`} value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} maxLength={120} /></label>
                  <label className="block"><span className={label}>参与形式</span>
                    <select className={`${field} mt-1`} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
                      {(["online", "offline", "hybrid", "unknown"] as Mode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m].zh}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className={label}>开始日期</span><input type="date" className={`${field} mt-1`} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
                  <label className="block"><span className={label}>结束日期</span><input type="date" className={`${field} mt-1`} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
                  <label className="block"><span className={label}>报名截止日期</span><input type="date" className={`${field} mt-1`} value={form.reg_deadline} onChange={(e) => setForm({ ...form, reg_deadline: e.target.value })} /></label>
                  <label className="block"><span className={label}>城市</span><input className={`${field} mt-1`} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} maxLength={60} placeholder="上海 / Singapore" /></label>
                  <label className="block"><span className={label}>奖金说明</span><input className={`${field} mt-1`} value={form.prize_raw} onChange={(e) => setForm({ ...form, prize_raw: e.target.value })} maxLength={200} /></label>
                  <label className="block"><span className={label}>报名费用</span><input className={`${field} mt-1`} value={form.fee_raw} onChange={(e) => setForm({ ...form, fee_raw: e.target.value })} maxLength={120} placeholder="免费 / ¥50 / S$68" /></label>
                  <label className="block"><span className={label}>官方链接</span><input className={`${field} mt-1`} value={form.official_url} onChange={(e) => setForm({ ...form, official_url: e.target.value })} placeholder="https://…" /></label>
                  <label className="block"><span className={label}>报名链接</span><input className={`${field} mt-1`} value={form.apply_url} onChange={(e) => setForm({ ...form, apply_url: e.target.value })} placeholder="https://…" /></label>
                  <label className="block sm:col-span-2"><span className={label}>赛事介绍</span><textarea className="mt-1 min-h-[90px] w-full rounded-xl border border-line bg-paper/60 px-3 py-2 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={6000} /></label>

                  <div className="sm:col-span-2">
                    <span className={label}>赛道（{form.categories.length}）</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {CATEGORIES.map((c) => {
                        const on = form.categories.includes(c.slug);
                        return (
                          <button
                            key={c.slug}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setForm({ ...form, categories: on ? form.categories.filter((x) => x !== c.slug) : [...form.categories, c.slug] })}
                            className={`rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-ink"}`}
                          >
                            {c.zh}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <span className={label}>参赛资格</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(Object.keys(ELIGIBILITY_LABELS) as EligibilityKey[]).map((k) => {
                        const on = form.eligibility.includes(k);
                        return (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setForm({ ...form, eligibility: on ? form.eligibility.filter((x) => x !== k) : [...form.eligibility, k] })}
                            className={`rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-ink"}`}
                          >
                            {ELIGIBILITY_LABELS[k].zh}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="block sm:col-span-2"><span className={label}>标签（逗号分隔）</span><input className={`${field} mt-1`} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="AI, Agent, 上海" /></label>
                  <label className="block sm:col-span-2"><span className={label}>策展备注（仅内部可见）</span><textarea className="mt-1 min-h-[60px] w-full rounded-xl border border-line bg-paper/60 px-3 py-2 text-[13px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" value={form.curated_note} onChange={(e) => setForm({ ...form, curated_note: e.target.value })} maxLength={500} /></label>
                  <label className="flex items-center gap-2 text-[13px] font-medium sm:col-span-2">
                    <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} className="h-4 w-4 accent-[#15161c]" />
                    设为精选（★ featured）
                  </label>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
                  <button type="submit" disabled={saving} className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60">{saving ? "保存中…" : "保存修改"}</button>
                  <button type="button" onClick={() => { const f = toForm(detail.event); f.categories = detail.categories; f.eligibility = detail.eligibility; f.tags = detail.tags.join(", "); setForm(f); setEditErrors([]); }} className="h-[36px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink">重置</button>
                  <span className="font-mono text-[11px] text-faint">保存后写入变更记录 · manual_override=1</span>
                </div>
              </form>

              {/* Sources */}
              <div className="border-t border-line px-4 py-3">
                <h3 className="text-[12.5px] font-bold text-muted">来源记录（{detail.sources.length}）</h3>
                {detail.sources.length === 0 ? (
                  <p className="mt-1 text-[12px] text-faint">无来源记录</p>
                ) : (
                  <ul className="mt-1.5 space-y-1 text-[12px]">
                    {detail.sources.map((s) => (
                      <li key={`${s.source_id}:${s.external_id}`} className="flex items-center gap-2">
                        <span className="rounded bg-ink-soft px-1.5 py-0.5 font-mono text-[10.5px]">{s.source_id}</span>
                        <span className="min-w-0 flex-1 truncate text-muted">{s.title}</span>
                        {!s.is_active ? <span className="text-faint">inactive</span> : null}
                        {s.source_url ? <a href={s.source_url} target="_blank" rel="noopener noreferrer nofollow" className="shrink-0 text-accent hover:underline">↗</a> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Changes */}
              <div className="border-t border-line px-4 py-3">
                <h3 className="text-[12.5px] font-bold text-muted">最近变更（{detail.changes.length}）</h3>
                {detail.changes.length === 0 ? (
                  <p className="mt-1 text-[12px] text-faint">暂无变更记录</p>
                ) : (
                  <ul className="mt-1.5 space-y-1 text-[12px]">
                    {detail.changes.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="font-mono text-[11px] text-faint">{fmtTime(c.created_at)}</span>
                        <span className="font-semibold">{c.field}</span>
                        <span className="min-w-0 break-all text-muted">{(c.old_value ?? "∅").slice(0, 60)} → {(c.new_value ?? "∅").slice(0, 60)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

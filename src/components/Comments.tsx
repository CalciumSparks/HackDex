"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ReportButton } from "@/components/ReportButton";

export interface CommentItem {
  id: number;
  author_name: string;
  body: string;
  user_id: number | null;
  author_handle?: string | null;
  /** "published" | "hidden" — hidden comments are only sent to admins */
  status?: string;
  created_at: string;
}

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

const MAX_BODY = 1000;
const MAX_NAME = 40;

/** "刚刚" / "3 小时前" / "2 天前" / "11月3日" — only called after mount to avoid SSR mismatch. */
function relativeTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  if (diff < 60_000) return "刚刚";
  const min = Math.floor(diff / 60_000);
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function absoluteTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

function AuthorTag({ item }: { item: CommentItem }) {
  const initial = (item.author_name || "匿").slice(0, 1).toUpperCase();
  const avatar = (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-soft font-mono text-[11px] font-bold text-ink" aria-hidden>
      {initial}
    </span>
  );
  if (item.user_id && item.author_handle) {
    return (
      <Link href={`/u/${item.author_handle}`} className="flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-ink hover:text-accent hover:underline">
        {avatar}
        <span className="truncate">{item.author_name}</span>
        <span className="shrink-0 font-mono text-[11px] font-normal text-faint">@{item.author_handle}</span>
      </Link>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-ink">
      {avatar}
      <span className="truncate">{item.author_name}</span>
    </span>
  );
}

/**
 * Comment thread for a team-up post or a project. Loads the list on mount unless `initial`
 * is supplied; signed-in users comment under their display_name, anonymous visitors pick a
 * nickname (or sign in to link the comment to their account).
 */
export function Comments({
  targetType,
  targetId,
  initial,
  signedInName = null,
  currentUserId = null,
  isAdmin = false,
  loginNext,
}: {
  targetType: "team_post" | "project";
  targetId: number;
  initial?: CommentItem[];
  /** display_name of the signed-in user, or null when anonymous */
  signedInName?: string | null;
  currentUserId?: number | null;
  isAdmin?: boolean;
  /** path to return to after signing in (defaults to the current location) */
  loginNext?: string;
}) {
  const [items, setItems] = useState<CommentItem[]>(initial ?? []);
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [loginHref, setLoginHref] = useState<string>(loginNext ?? "/login");

  useEffect(() => {
    setMounted(true);
    if (!loginNext) {
      try {
        const here = window.location.pathname + window.location.search;
        setLoginHref(`/login?next=${encodeURIComponent(here)}`);
      } catch {
        /* ignore */
      }
    }
  }, [loginNext]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams({ target_type: targetType, target_id: String(targetId) });
      const res = await fetch(`/api/comments?${qs.toString()}`, { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; items?: CommentItem[]; error?: string };
      if (res.ok && data.ok && Array.isArray(data.items)) {
        setItems(data.items);
      } else {
        setLoadError(data.error ?? `加载评论失败（${res.status}）`);
      }
    } catch {
      setLoadError("加载评论失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId]);

  useEffect(() => {
    if (initial) return;
    void load();
  }, [initial, load]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const text = body.trim();
    if (text.length < 2) return setNotice({ ok: false, message: "评论至少 2 个字" });
    if (text.length > MAX_BODY) return setNotice({ ok: false, message: `评论不能超过 ${MAX_BODY} 字` });
    const anonName = name.trim();
    if (!signedInName && (anonName.length < 2 || anonName.length > MAX_NAME)) {
      return setNotice({ ok: false, message: "请填写昵称（2–40 个字），或登录后评论" });
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_type: targetType,
          target_id: targetId,
          body: text,
          ...(signedInName ? {} : { author_name: anonName }),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: number; item?: CommentItem; error?: string };
      if (res.ok && data.ok && data.id) {
        if (data.item) {
          setItems((list) => [...list, data.item!]);
        } else {
          void load();
        }
        setBody("");
        setNotice({ ok: true, message: "评论已发布。" });
      } else {
        setNotice({ ok: false, message: data.error ?? `评论失败（${res.status}），请稍后重试` });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (busy) return;
    if (!window.confirm("确定删除这条评论吗？")) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/comments/${id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setItems((list) => list.filter((c) => c.id !== id));
        setNotice({ ok: true, message: "评论已删除。" });
      } else {
        setNotice({ ok: false, message: data.error ?? "删除失败，请稍后重试" });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">评论 · {items.length}</h4>
        {signedInName ? (
          <span className="truncate text-[11.5px] text-faint">以 {signedInName} 的身份评论</span>
        ) : (
          <span className="text-[11.5px] text-faint">
            <Link href={loginHref} className="font-semibold text-accent hover:underline">登录</Link> 后评论会关联到你的账号
          </span>
        )}
      </div>

      {loading ? (
        <p className="mt-2 text-[12.5px] text-faint">正在加载评论…</p>
      ) : loadError ? (
        <p className="mt-2 text-[12.5px] text-accent">
          {loadError}{" "}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            重试
          </button>
        </p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-faint">还没有评论，来说两句吧。</p>
      ) : (
        <ul className="mt-2 space-y-2.5">
          {items.map((c) => {
            const canDelete = isAdmin || (currentUserId !== null && c.user_id !== null && c.user_id === currentUserId);
            const hidden = c.status === "hidden";
            return (
              <li key={c.id} className={`rounded-xl px-3 py-2 ${hidden ? "border border-dashed border-line-strong bg-surface" : "bg-paper"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <AuthorTag item={c} />
                  {hidden ? (
                    <span className="shrink-0 rounded-full border border-accent/30 bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-accent">已隐藏</span>
                  ) : null}
                  <time
                    dateTime={c.created_at}
                    title={absoluteTime(c.created_at)}
                    className="ml-auto shrink-0 font-mono text-[11px] text-faint"
                    suppressHydrationWarning
                  >
                    {mounted ? relativeTime(c.created_at) : absoluteTime(c.created_at)}
                  </time>
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => void remove(c.id)}
                      disabled={busy}
                      className="shrink-0 font-mono text-[11px] text-faint underline-offset-2 hover:text-accent hover:underline disabled:opacity-60"
                    >
                      删除
                    </button>
                  ) : (
                    <ReportButton targetType="comment" targetId={c.id} className="shrink-0" />
                  )}
                </div>
                <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-relaxed text-ink">{c.body}</p>
              </li>
            );
          })}
        </ul>
      )}

      {notice ? (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`mt-2 rounded-xl px-3 py-1.5 text-[12.5px] font-medium ${
            notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"
          }`}
        >
          {notice.message}
        </p>
      ) : null}

      <form onSubmit={submit} className="mt-3 space-y-2" noValidate>
        {!signedInName ? (
          <input
            name="author_name"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, MAX_NAME))}
            placeholder="你的昵称（2–40 字）"
            aria-label="评论昵称"
            maxLength={MAX_NAME}
            className={input}
            autoComplete="nickname"
          />
        ) : null}
        <textarea
          name="body"
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, MAX_BODY))}
          rows={2}
          maxLength={MAX_BODY}
          placeholder="写下你的评论或补充信息…"
          aria-label="评论内容"
          className={textarea}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy}
            className="h-[36px] rounded-xl bg-ink px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "发送中…" : "发表评论"}
          </button>
          <span className="text-[11px] text-faint">{body.trim().length}/{MAX_BODY}</span>
        </div>
      </form>
    </div>
  );
}

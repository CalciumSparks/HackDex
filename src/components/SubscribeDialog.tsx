"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

export type SubscribeDialogSP = Record<string, string | string[] | undefined>;

interface FeedUrls {
  rss: string;
  atom: string;
  ics: string;
  json: string;
}

interface SubscribeResponse {
  ok?: boolean;
  token?: string;
  params?: string;
  label?: string;
  urls?: FeedUrls;
  error?: string;
}

type Status = "idle" | "loading" | "ready" | "error";

const FEED_ROWS: { kind: keyof FeedUrls; label: string; hint: string }[] = [
  { kind: "rss", label: "RSS", hint: "RSS 阅读器 · 飞书 / Slack 机器人" },
  { kind: "ics", label: "ICS", hint: "日历订阅 · Apple 日历 / Outlook / Google" },
  { kind: "json", label: "JSON", hint: "JSON Feed 1.1 · 脚本 / 自动化" },
  { kind: "atom", label: "Atom", hint: "Atom 阅读器 · 通用订阅客户端" },
];

/** Current filter state as a query string, without pagination params. */
function buildParamString(sp: SubscribeDialogSP): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "page" || k === "size") continue;
    if (Array.isArray(v)) {
      const joined = v
        .map((x) => x.trim())
        .filter(Boolean)
        .join(",");
      if (joined) p.set(k, joined);
    } else if (v !== "") {
      p.set(k, v);
    }
  }
  return p.toString();
}

function copyText(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.left = "-1000px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** navigator.clipboard first, execCommand("copy") fallback, then a manual-select hint. */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* permission denied / insecure context → fall through */
  }
  return copyText(text);
}

function RssIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14" />
      <circle cx="6" cy="18" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SubscribeDialog({
  sp,
  triggerLabel = "订阅更新",
  className,
}: {
  sp: SubscribeDialogSP;
  triggerLabel?: string;
  className?: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const params = useMemo(() => buildParamString(sp), [sp]);

  const [status, setStatus] = useState<Status>("idle");
  const [urls, setUrls] = useState<FeedUrls | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [unsubscribing, setUnsubscribing] = useState(false);
  const [unsubscribed, setUnsubscribed] = useState(false);

  /** The params string the current token was created for (so reopening does not re-POST). */
  const activeParams = useRef<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  // A new filter (navigation) invalidates the previously issued token.
  useEffect(() => {
    if (activeParams.current !== null && activeParams.current !== params) {
      activeParams.current = null;
      setStatus("idle");
      setUrls(null);
      setToken(null);
      setError(null);
      setUnsubscribed(false);
      if (detailsRef.current) detailsRef.current.open = false;
    }
  }, [params]);

  const subscribe = useCallback(async () => {
    setStatus("loading");
    setError(null);
    setUnsubscribed(false);
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ params }),
      });
      const data = (await res.json().catch(() => ({}))) as SubscribeResponse;
      if (!alive.current) return;
      if (!res.ok || !data.ok || !data.token || !data.urls) {
        setStatus("error");
        setError(data.error === "invalid_email" ? "邮箱格式不正确" : `生成订阅链接失败（HTTP ${res.status}）`);
        return;
      }
      activeParams.current = params;
      setToken(data.token);
      setUrls(data.urls);
      setLabel(data.label ?? "");
      setStatus("ready");
    } catch {
      if (!alive.current) return;
      setStatus("error");
      setError("网络异常，无法生成订阅链接，请稍后重试。");
    }
  }, [params]);

  const handleToggle = useCallback(() => {
    const open = detailsRef.current?.open ?? false;
    if (!open) {
      setCopied(null);
      return;
    }
    // Reopening for the same filter keeps the existing links; errors / idle retry.
    if (activeParams.current === params && status === "ready") return;
    if (status === "loading") return;
    void subscribe();
  }, [params, status, subscribe]);

  const close = useCallback(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, []);

  const handleCopy = useCallback(async (kind: string, text: string) => {
    const ok = await writeClipboard(text);
    if (!ok) {
      setCopied(`manual:${kind}`);
      return;
    }
    setCopied(kind);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => {
      setCopied((cur) => (cur === kind ? null : cur));
    }, 1800);
  }, []);

  const handleUnsubscribe = useCallback(async () => {
    if (!token || unsubscribing) return;
    setUnsubscribing(true);
    setError(null);
    try {
      const res = await fetch(`/api/subscribe/${encodeURIComponent(token)}`, { method: "DELETE" });
      if (!alive.current) return;
      if (!res.ok && res.status !== 404) {
        setError(`取消订阅失败（HTTP ${res.status}），请稍后重试。`);
        return;
      }
      activeParams.current = null;
      setToken(null);
      setUrls(null);
      setStatus("idle");
      setUnsubscribed(true);
      setCopied(null);
    } catch {
      if (!alive.current) return;
      setError("网络异常，取消订阅失败，请稍后重试。");
    } finally {
      if (alive.current) setUnsubscribing(false);
    }
  }, [token, unsubscribing]);

  const activeLabel = label.trim() && label !== "全部可报名" ? label : "全部可报名";

  return (
    <details ref={detailsRef} onToggle={handleToggle} className={`relative ${className ?? ""}`}>
      <summary className="inline-flex h-[36px] cursor-pointer select-none items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-[13px] font-medium text-ink transition-colors hover:border-ink">
        <RssIcon />
        {triggerLabel}
      </summary>

      <div
        className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
        role="dialog"
        aria-modal="true"
        aria-label="订阅这个筛选"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <button type="button" aria-label="关闭订阅对话框" className="absolute inset-0 cursor-default bg-ink/40" onClick={close} />

        <div className="relative z-10 max-h-[86vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-paper px-4 pb-7 pt-2 shadow-pop sm:max-w-lg sm:rounded-2xl sm:px-5 sm:pb-5 sm:pt-4">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Subscribe · 订阅更新</div>
              <h2 className="mt-1 text-[18px] font-bold tracking-[-0.015em]">订阅这个筛选</h2>
            </div>
            <button
              type="button"
              aria-label="关闭"
              onClick={close}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-surface text-muted transition-colors hover:border-ink hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            把当前筛选保存成一个只读订阅源，交给 RSS 阅读器、飞书机器人或日历即可持续收到新赛事与截止变化。同一 token 只包含筛选条件，不含任何个人信息。
          </p>

          <noscript>
            <p className="mt-3 rounded-xl border border-line bg-surface px-3.5 py-3 text-[13px] leading-relaxed text-muted">
              生成订阅链接需要启用 JavaScript。也可以直接使用精选订阅源：
              <Link href="/feeds" className="font-medium text-accent hover:underline">
                /feeds
              </Link>
              ，或把当前筛选参数拼到 <span className="font-mono text-[12px]">/api/feeds/rss?…</span> 后面。
            </p>
          </noscript>

          {status === "loading" ? (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-3 text-[13px] text-muted">
              <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-line-strong border-t-accent" aria-hidden />
              正在生成订阅链接…
            </div>
          ) : null}

          {status === "error" ? (
            <div className="mt-4 rounded-xl border border-line bg-surface px-3.5 py-3">
              <p className="text-[13px] font-medium text-ink">{error ?? "生成订阅链接失败，请稍后重试。"}</p>
              <button
                type="button"
                onClick={() => void subscribe()}
                className="mt-2 rounded-lg bg-ink px-3 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent"
              >
                重试
              </button>
            </div>
          ) : null}

          {unsubscribed && status !== "ready" ? (
            <div className="mt-4 rounded-xl border border-line bg-green-soft px-3.5 py-3 text-[13px] font-medium text-green">
              已取消订阅，之前的订阅链接已失效。关闭后重新打开可生成新的链接。
            </div>
          ) : null}

          {status === "ready" && urls ? (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px]">
                <span className="text-faint">当前筛选</span>
                <span className="rounded-full bg-ink-soft px-2 py-0.5 font-medium text-ink">{activeLabel}</span>
                {params ? (
                  <code className="ml-auto max-w-full truncate font-mono text-[11px] text-faint" title={params}>
                    ?{params}
                  </code>
                ) : null}
              </div>

              <ul className="mt-3 space-y-2.5">
                {FEED_ROWS.map((row) => {
                  const url = urls[row.kind];
                  const isCopied = copied === row.kind;
                  const manual = copied === `manual:${row.kind}`;
                  return (
                    <li key={row.kind} className="rounded-xl border border-line bg-surface p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-md bg-ink px-1.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white">
                            {row.label}
                          </span>
                          <span className="truncate text-[12.5px] text-muted">{row.hint}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(row.kind, url)}
                          aria-label={`复制 ${row.label} 链接`}
                          className={`shrink-0 rounded-lg border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                            isCopied ? "border-green bg-green-soft text-green" : "border-line bg-surface text-ink hover:border-ink"
                          }`}
                        >
                          {isCopied ? "已复制" : "复制"}
                        </button>
                      </div>
                      <code className="mt-2 block break-all rounded-lg border border-line/70 bg-paper px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-ink/85">
                        {url}
                      </code>
                      {manual ? (
                        <p className="mt-1.5 text-[11.5px] text-amber">浏览器不允许自动复制，请长按或手动选中上方链接后复制。</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleUnsubscribe()}
                    disabled={unsubscribing || !token}
                    className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
                  >
                    {unsubscribing ? "正在取消…" : "取消订阅"}
                  </button>
                  <Link href="/feeds" onClick={close} className="text-[12.5px] font-medium text-muted hover:text-accent">
                    全部订阅源与用法 →
                  </Link>
                </div>
                <span className="text-[11.5px] text-faint">取消后此链接立即失效</span>
              </div>

              {error ? <p className="mt-2 text-[12.5px] font-medium text-accent">{error}</p> : null}
              <p className="mt-2 text-[11.5px] leading-relaxed text-faint">
                提示：把链接收藏或粘贴到 RSS 阅读器（Feedly、Inoreader、NetNewsWire）或支持「订阅链接」的飞书 / 日历应用即可。数据每 6 小时刷新一次。
              </p>
            </>
          ) : null}
        </div>
      </div>
    </details>
  );
}

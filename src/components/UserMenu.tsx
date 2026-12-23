"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";

/**
 * Header account widget.
 *
 *  - Signed out: 「登录」 link (`/login`) + subtle 「注册」 (`/login?mode=register`).
 *  - Signed in:  avatar monogram button → dropdown with account page link, notifications badge
 *                (unread count from /api/notifications), public profile link and 「退出登录」.
 *
 * Auth state is resolved client-side from /api/auth/me so the root layout stays renderable
 * without calling cookies() and every page can remain as static as it was. The widget refreshes
 * on route change and whenever any component dispatches `window.dispatchEvent(new Event("hackdex:auth"))`.
 */

export interface MenuUser {
  id: number;
  handle: string;
  display_name: string;
  role: string;
}

interface MeResponse {
  ok?: boolean;
  user?: MenuUser | null;
}

const AUTH_EVENT = "hackdex:auth";

/** Let the header know the session changed (call after login / logout / account deletion). */
export function notifyAuthChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_EVENT));
}

function monogram(name: string): string {
  const s = name.trim();
  return s ? s.slice(0, 1).toUpperCase() : "H";
}

export function UserMenu() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<MenuUser | null | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const loadMe = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as MeResponse;
      const u = data.user ?? null;
      setUser(u);
      if (!u) setUnread(0);
    } catch {
      // Network blip: keep whatever state we had (undefined shows the signed-out links).
    }
  }, []);

  const loadUnread = useCallback(async (signedIn: boolean) => {
    if (!signedIn) {
      setUnread(0);
      return;
    }
    try {
      const res = await fetch("/api/notifications", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; unread?: number };
      if (data.ok && typeof data.unread === "number") setUnread(data.unread);
    } catch {
      /* badge is best-effort */
    }
  }, []);

  // Resolve on mount, on route change, and after explicit auth events.
  useEffect(() => {
    void loadMe();
    const onAuth = () => void loadMe();
    const onFocus = () => void loadMe();
    window.addEventListener(AUTH_EVENT, onAuth);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener(AUTH_EVENT, onAuth);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadMe, pathname]);

  useEffect(() => {
    if (user === undefined) return;
    void loadUnread(!!user);
  }, [user, loadUnread, pathname]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      /* ignore — the cookie state on the next request is the source of truth */
    } finally {
      setBusy(false);
      setOpen(false);
      setUser(null);
      setUnread(0);
      notifyAuthChanged();
      router.push("/");
      router.refresh();
    }
  }

  if (user === undefined) {
    // Pre-hydration / loading: reserve a stable slot so the header does not jump.
    return <span aria-hidden className="inline-block h-8 w-[68px] rounded-full bg-ink-soft/70" />;
  }

  if (!user) {
    return (
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Link
          href="/login"
          className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink"
        >
          登录
        </Link>
        <Link
          href="/login?mode=register"
          className="inline-flex h-8 items-center rounded-full px-2.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-ink-soft hover:text-ink"
        >
          注册
        </Link>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`账号菜单：${user.display_name}`}
        onClick={() => setOpen((o) => !o)}
        className="relative grid h-8 w-8 place-items-center rounded-full bg-ink font-mono text-[13px] font-bold text-accent ring-2 ring-transparent transition-shadow hover:ring-accent/40"
      >
        {monogram(user.display_name || user.handle)}
        {unread > 0 ? (
          <span
            aria-label={`${unread} 条未读通知`}
            className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[9.5px] font-bold leading-none text-white ring-2 ring-paper"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="账号菜单"
          className="animate-fade absolute right-0 top-[calc(100%+8px)] z-50 w-[236px] overflow-hidden rounded-card border border-line bg-surface shadow-pop"
        >
          <div className="border-b border-line bg-paper/60 px-3.5 py-3">
            <div className="truncate text-[13.5px] font-bold">{user.display_name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11.5px] text-muted">
              <span>@{user.handle}</span>
              {user.role === "admin" ? <span className="rounded bg-accent-soft px-1.5 py-px font-sans text-[10.5px] font-semibold text-accent">管理员</span> : null}
            </div>
          </div>
          <div className="py-1">
            <Link
              href="/account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-2 px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-ink-soft"
            >
              <span>我的账号</span>
              {unread > 0 ? (
                <span className="rounded-full bg-accent px-1.5 py-px font-mono text-[10.5px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>
              ) : null}
            </Link>
            <Link
              href={`/u/${user.handle}`}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="block px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-ink-soft"
            >
              公开主页
            </Link>
            <Link
              href="/account#notifications"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-2 px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-ink-soft"
            >
              <span>站内通知</span>
              <span className="font-mono text-[11px] text-faint">{unread > 0 ? `${unread} 条未读` : "无未读"}</span>
            </Link>
          </div>
          <div className="border-t border-line py-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => void logout()}
              disabled={busy}
              className="block w-full px-3.5 py-2 text-left text-[13px] font-medium text-accent transition-colors hover:bg-accent-soft disabled:opacity-60"
            >
              {busy ? "退出中…" : "退出登录"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

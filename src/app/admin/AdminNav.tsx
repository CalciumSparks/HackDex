"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface AdminNavCounts {
  submissions: number;
  reports: number;
  claims: number;
  corrections: number;
  merges: number;
  total: number;
}

interface Tab {
  href: string;
  label: string;
  count?: number;
}

/**
 * Shared sub-navigation for every `/admin/*` page. Shows a global "待处理" badge
 * (pending submissions + reports + claims + corrections + merge candidates).
 */
export function AdminNav({ counts, actor }: { counts: AdminNavCounts; actor: { label: string; mode: string } }) {
  const pathname = usePathname() || "/admin";
  const tabs: Tab[] = [
    { href: "/admin", label: "概览" },
    { href: "/admin/events", label: "赛事" },
    { href: "/admin/submissions", label: "投稿", count: counts.submissions },
    { href: "/admin/posts", label: "举报", count: counts.reports },
    { href: "/admin/users", label: "用户" },
    { href: "/admin/claims", label: "认领", count: counts.claims + counts.corrections },
    { href: "/admin/merge", label: "重复", count: counts.merges },
    { href: "/admin/organizer", label: "组织者" },
    { href: "/admin/teams", label: "组队帖" },
    { href: "/admin/audit", label: "审计" },
  ];
  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <nav aria-label="管理后台导航" className="sticky top-0 z-30 -mx-4 border-b border-line bg-paper/95 px-4 backdrop-blur sm:-mx-6 sm:px-6">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-3 gap-y-1 py-2">
        <Link href="/admin" className="mr-1 flex items-center gap-1.5 text-[13px] font-bold tracking-[-0.01em] text-ink">
          <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden />
          HackDex 管理后台
        </Link>
        <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {tabs.map((t) => {
            const active = isActive(t.href);
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex h-[30px] items-center gap-1 rounded-full border px-2.5 text-[12.5px] font-semibold transition-colors ${
                    active ? "border-ink bg-ink text-white" : "border-transparent text-muted hover:border-line hover:bg-surface hover:text-ink"
                  }`}
                >
                  {t.label}
                  {t.count && t.count > 0 ? (
                    <span className={`rounded-full px-1.5 font-mono text-[10.5px] leading-[16px] ${active ? "bg-accent text-white" : "bg-accent-soft text-accent"}`}>{t.count}</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-2 text-[11.5px] text-faint">
          <span
            className={`hidden items-center gap-1 rounded-md px-1.5 py-0.5 font-mono sm:inline-flex ${
              counts.total > 0 ? "bg-accent-soft text-accent" : "bg-green-soft text-green"
            }`}
            title="待处理：投稿 + 举报 + 认领/纠错 + 疑似重复"
          >
            待处理 {counts.total}
          </span>
          <span className="font-mono">
            {actor.label}
            {actor.mode === "open" ? " · OPEN" : actor.mode === "bootstrap" ? " · 引导模式" : ""}
          </span>
        </div>
      </div>
    </nav>
  );
}

/** Shown when a visitor without an admin session opens an `/admin/*` page. */
export function AdminLoginRequired({ title, hint }: { title?: string; hint?: string }) {
  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-14 sm:px-6">
      <div className="rounded-card border border-line bg-surface p-6 sm:p-8">
        <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">管理员鉴权</span>
        <h1 className="mt-3 text-[24px] font-bold tracking-[-0.02em]">{title ?? "需要管理员登录"}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">
          {hint ?? "该页面属于 HackDex 管理后台，仅限管理员账号访问。请使用管理员账号登录后重试。"}
        </p>
        <p className="mt-2 text-[13px] text-muted">
          已有账号但忘记切换？<Link href="/login?next=/admin" className="font-medium text-accent hover:underline">前往登录页</Link>
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/login?next=/admin" className="inline-flex h-[38px] items-center rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent">
            去登录 / 注册
          </Link>
          <Link href="/" className="inline-flex h-[38px] items-center rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold hover:border-ink">
            回到站点
          </Link>
        </div>
        <div className="mt-5 rounded-xl border border-line bg-paper/60 p-3 text-[12.5px] leading-relaxed text-muted">
          <p className="font-semibold text-ink">首次使用 / 本地开发</p>
          <p className="mt-1">
            在数据库还没有任何管理员账号时，可通过 <code className="font-mono text-[12px]">POST /api/auth/register</code> 携带{" "}
            <code className="font-mono text-[12px]">ADMIN_SETUP_TOKEN</code> 注册第一个管理员；本地调试也可设置环境变量{" "}
            <code className="font-mono text-[12px]">HACKDEX_ADMIN_OPEN=1</code> 临时开放后台页面。
          </p>
        </div>
      </div>
    </div>
  );
}

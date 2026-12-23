import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { UserMenu } from "@/components/UserMenu";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "HackDex · 黑客松活动聚合搜索",
    template: "%s · HackDex",
  },
  description:
    "HackDex 聚合 Devpost、MLH、Devfolio、Unstop、DoraHacks、HackerTrip 等 8 个来源的黑客松与 AI 赛事，自动去重、归一化、标注来源，按时间 / 城市 / 赛道 / 奖金 / 报名状态检索。",
  keywords: ["黑客松", "hackathon", "AI 黑客松", "黑客马拉松", "hackathon 聚合", "赛事日历", "开发者活动"],
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: {
    title: "HackDex · 黑客松活动聚合搜索",
    description: "一个搜索框，找到全网正在报名的黑客松。多源聚合 · 自动去重 · 来源可溯。",
    type: "website",
    locale: "zh_CN",
  },
};

export const viewport: Viewport = {
  themeColor: "#f7f6f2",
  width: "device-width",
  initialScale: 1,
};

const NAV = [
  { href: "/", label: "发现", icon: "compass" },
  { href: "/reports", label: "报告", icon: "chart" },
  { href: "/teams", label: "组队", icon: "users" },
  { href: "/projects", label: "作品", icon: "folder" },
  { href: "/calendar", label: "日历", icon: "calendar" },
  { href: "/map", label: "地图", icon: "map" },
  { href: "/sources", label: "数据源", icon: "database" },
  { href: "/about", label: "关于", icon: "info" },
] as const;

function NavIcon({ name, className }: { name: string; className?: string }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (name) {
    case "compass":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="m15.5 8.5-2 5-5 2 2-5z" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2.5" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      );
    case "map":
      return (
        <svg {...common}>
          <path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.4" />
        </svg>
      );
    case "chart":
      return (
        <svg {...common}>
          <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M2.8 20c.5-3.2 3-5 6.2-5s5.7 1.8 6.2 5M16 5.2a3.2 3.2 0 0 1 0 6.3M21.2 20c-.3-2.2-1.5-3.8-3.4-4.6" />
        </svg>
      );
    case "folder":
      return (
        <svg {...common}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "database":
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="7.5" ry="3" />
          <path d="M4.5 6v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3V6M4.5 12v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6M12 7.5h.01" />
        </svg>
      );
  }
}

function BrandMark() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="HackDex 首页">
      <span className="relative grid h-8 w-8 place-items-center rounded-[9px] bg-ink text-accent transition-transform group-hover:-rotate-6">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M5 12h4l2.5-6 3 12 2.3-6H19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-accent ring-2 ring-paper" />
      </span>
      <span className="text-[19px] font-bold tracking-[-0.02em]">
        Hack<span className="text-accent">Dex</span>
      </span>
    </Link>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-md">
          <div className="mx-auto flex h-14 w-full max-w-[1320px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
            <BrandMark />
            <nav className="hidden items-center gap-1 md:flex" aria-label="主导航">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13.5px] font-medium text-muted transition-colors hover:bg-ink-soft hover:text-ink"
                >
                  <NavIcon name={n.icon} className="opacity-70" />
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Link
                href="/about#methodology"
                className="hidden rounded-full border border-line px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink lg:inline-flex"
              >
                数据方法论
              </Link>
              <UserMenu />
              <Link
                href="/submit"
                className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                提交赛事
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        {/* Mobile bottom tab bar (desktop uses the header nav) */}
        <nav aria-label="底部导航" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-2 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md md:hidden">
          <div className="mx-auto flex max-w-md items-stretch justify-between">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1 text-[10.5px] font-medium text-muted hover:text-ink">
                <NavIcon name={n.icon} />
                {n.label}
              </Link>
            ))}
          </div>
        </nav>
        <div className="h-[54px] md:hidden" aria-hidden />

        <footer className="mt-16 border-t border-line bg-surface">
          <div className="mx-auto grid w-full max-w-[1320px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
            <div>
              <BrandMark />
              <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-muted">
                黑客松活动聚合搜索。多源采集、自动去重、字段级溯源——每一条信息都告诉你它来自哪里、何时被核验。
              </p>
              <p className="mt-3 font-mono text-[11px] text-faint">HackDex v0.1 · 开源索引 · 非商业预览</p>
            </div>
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-wider text-faint">探索</div>
              <ul className="mt-3 space-y-2 text-[13.5px] text-muted">
                <li><Link className="hover:text-ink" href="/">全部赛事</Link></li>
                <li><Link className="hover:text-ink" href="/calendar">日历视图</Link></li>
                <li><Link className="hover:text-ink" href="/map">地图视图</Link></li>
                <li><Link className="hover:text-ink" href="/?closing=7&sort=deadline">7 天内截止</Link></li>
                <li><Link className="hover:text-ink" href="/me">我的收藏与推荐</Link></li>
                <li><Link className="hover:text-ink" href="/account">我的账号</Link></li>
                <li><Link className="hover:text-ink" href="/reports">数据报告与排行榜</Link></li>
                <li><Link className="hover:text-ink" href="/teams">找队友</Link></li>
                <li><Link className="hover:text-ink" href="/projects">作品展示</Link></li>
              </ul>
            </div>
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-wider text-faint">数据</div>
              <ul className="mt-3 space-y-2 text-[13.5px] text-muted">
                <li><Link className="hover:text-ink" href="/sources">数据源与核验</Link></li>
                <li><Link className="hover:text-ink" href="/feeds">订阅源（RSS / ICS）</Link></li>
                <li><Link className="hover:text-ink" href="/landing">专题：城市 / 赛道 / 国家</Link></li>
                <li><Link className="hover:text-ink" href="/admin/merge">疑似重复队列</Link></li>
                <li><Link className="hover:text-ink" href="/admin/claims">认领与纠错队列</Link></li>
                <li><Link className="hover:text-ink" href="/submit">提交 / 纠错</Link></li>
                <li><Link className="hover:text-ink" href="/api/docs">开放 API 文档（v1）</Link></li>
                <li><Link className="hover:text-ink" href="/api/events">开放 JSON API（旧版）</Link></li>
                <li><Link className="hover:text-ink" href="/admin/teams">组队帖管理</Link></li>
                <li><Link className="hover:text-ink" href="/admin/organizer">主办方编辑链接</Link></li>
                <li><Link className="hover:text-ink" href="/admin">管理后台</Link></li>
                <li><Link className="hover:text-ink" href="/login">登录 / 注册</Link></li>
              </ul>
            </div>
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-wider text-faint">声明</div>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                所有赛事信息均标注来源，最终以主办方官方页面为准。若发现过期或错误信息，欢迎提交纠错。
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}

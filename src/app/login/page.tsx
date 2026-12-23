import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "登录 / 注册",
  description: "登录或注册 HackDex 账号：可选账号系统，用于发布组队帖、展示作品与接收通知。",
  robots: { index: false, follow: true },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Only allow same-origin relative paths such as "/account" (never "//evil.com" or full URLs). */
function safeNext(raw: string | string[] | undefined): string {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v || typeof v !== "string") return "/";
  const trimmed = v.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return "/";
  if (/[\r\n]/.test(trimmed)) return "/";
  return trimmed;
}

export default async function LoginPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const isRegister = (Array.isArray(sp.mode) ? sp.mode[0] : sp.mode) === "register";

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,420px)] md:items-start">
        <div>
          <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-faint">
            <Link href="/" className="hover:text-ink">发现</Link>
            <span aria-hidden>/</span>
            <span className="text-muted">登录 / 注册</span>
          </nav>
          <div className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Account · 可选账号</div>
          <h1 className="mt-2 text-[28px] font-bold leading-[1.15] tracking-[-0.03em] sm:text-[36px]">
            一个账号，<span className="text-accent">追踪你的黑客松足迹</span>
          </h1>
          <p className="mt-3 max-w-lg text-[14.5px] leading-relaxed text-muted">
            浏览、搜索、日历、地图和订阅完全不需要登录。注册账号之后，你可以：
          </p>
          <ul className="mt-4 space-y-2 text-[14px] text-muted">
            {[
              "发布组队帖时自动绑定作者身份，在「我的账号」统一查看",
              "提交作品并展示在你的公开个人主页 /u/你的用户名",
              "在收到审核结果、组队回复或管理员通知时看到站内消息",
              "维护个人资料（城市、技能、主页），让队友更快找到你",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 rounded-card border border-line bg-surface p-4 text-[12.5px] leading-relaxed text-muted">
            <p className="font-semibold text-ink">安全与隐私</p>
            <p className="mt-1">
              密码使用 scrypt 加盐哈希存储；会话使用 httpOnly Cookie（30 天有效），退出登录或修改密码后旧会话立即失效。邮箱不会在公开页面展示。
            </p>
          </div>
        </div>

        <div className="animate-rise">
          <LoginForm next={next} />
          {isRegister ? (
            <p className="mt-3 text-center text-[12px] text-faint">已切换到注册模式，填写上方表单即可创建账号。</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

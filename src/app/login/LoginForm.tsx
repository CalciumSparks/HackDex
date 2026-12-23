"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { notifyAuthChanged } from "@/components/UserMenu";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

type Tab = "login" | "register";

interface AuthUser {
  id: number;
  handle: string;
  display_name: string;
  role: string;
}

interface AuthResponse {
  ok?: boolean;
  user?: AuthUser;
  error?: string;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-ink">
        {label}
        {hint ? <span className="font-normal text-faint">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

/**
 * Login / registration form. `next` is already validated by the server page: it either starts
 * with a single "/" (and not "//") or is "/".
 */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("login");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Login state
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  // Register state
  const [handle, setHandle] = useState("");
  const [email, setEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [adminToken, setAdminToken] = useState("");

  function switchTab(t: Tab) {
    setTab(t);
    setError(null);
    setNotice(null);
  }

  async function postJson(url: string, body: unknown): Promise<{ res: Response; data: AuthResponse }> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as AuthResponse;
    return { res, data };
  }

  async function onLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const { res, data } = await postJson("/api/auth/login", { identifier, password });
      if (!res.ok || !data.ok) {
        setError(data.error ?? `登录失败（HTTP ${res.status}）`);
        return;
      }
      notifyAuthChanged();
      router.push(next);
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function onRegister(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const h = handle.trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(h)) {
      setError("用户名需为 3–20 位字母、数字或下划线");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("邮箱格式不正确");
      return;
    }
    if (regPassword.length < 8) {
      setError("密码至少 8 位");
      return;
    }
    setBusy(true);
    try {
      const { res, data } = await postJson("/api/auth/register", {
        handle: h,
        email: email.trim(),
        password: regPassword,
        display_name: displayName.trim() || undefined,
        admin_setup_token: adminToken.trim() || undefined,
      });
      if (!res.ok || !data.ok) {
        setError(data.error ?? `注册失败（HTTP ${res.status}）`);
        return;
      }
      setNotice("注册成功，已自动登录。可以前往「我的账号」补充城市、技能和主页，让组队帖与作品更有辨识度。");
      notifyAuthChanged();
      router.push(next);
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  const tabBtn = (t: Tab, label: string) => (
    <button
      key={t}
      type="button"
      role="tab"
      aria-selected={tab === t}
      onClick={() => switchTab(t)}
      className={`flex-1 rounded-xl px-3 py-2 text-[13.5px] font-semibold transition-colors ${
        tab === t ? "bg-ink text-white" : "text-muted hover:bg-ink-soft hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="rounded-card border border-line bg-surface p-5 shadow-pop sm:p-6">
      <div role="tablist" aria-label="登录或注册" className="flex gap-1 rounded-xl border border-line bg-paper p-1">
        {tabBtn("login", "登录")}
        {tabBtn("register", "注册")}
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 rounded-xl border border-line bg-green-soft px-3 py-2 text-[13px] font-medium text-green">
          {notice}
        </p>
      ) : null}

      {tab === "login" ? (
        <form onSubmit={onLogin} className="mt-5 space-y-4" noValidate>
          <Field label="用户名或邮箱">
            <input
              name="identifier"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className={input}
              placeholder="handle 或 you@example.com"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </Field>
          <Field label="密码">
            <input
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={input}
              placeholder="至少 8 位"
              autoComplete="current-password"
              required
            />
          </Field>
          <button
            type="submit"
            disabled={busy || !identifier.trim() || !password}
            className="h-[42px] w-full rounded-xl bg-ink px-5 text-[14px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "登录中…" : "登录"}
          </button>
          <p className="text-center text-[12.5px] text-muted">
            还没有账号？{" "}
            <button type="button" onClick={() => switchTab("register")} className="font-semibold text-accent hover:underline">
              免费注册
            </button>
          </p>
        </form>
      ) : (
        <form onSubmit={onRegister} className="mt-5 space-y-4" noValidate>
          <Field label="用户名" hint="3–20 位字母、数字或下划线，登录与个人主页地址使用">
            <input
              name="handle"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className={input}
              placeholder="例如：agent_builder"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={20}
              required
            />
          </Field>
          <Field label="邮箱" hint="仅用于账号找回，不会公开">
            <input
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={input}
              placeholder="you@example.com"
              autoComplete="email"
              inputMode="email"
              required
            />
          </Field>
          <Field label="密码" hint="至少 8 位">
            <input
              name="password"
              type="password"
              value={regPassword}
              onChange={(e) => setRegPassword(e.target.value)}
              className={input}
              placeholder="至少 8 位"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Field>
          <Field label="昵称（可选）" hint="不填则默认使用用户名">
            <input
              name="display_name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={input}
              placeholder="组队帖和作品上显示的名字"
              maxLength={40}
              autoComplete="nickname"
            />
          </Field>

          <details className="rounded-xl border border-line bg-paper/60 px-3.5 py-2.5">
            <summary className="cursor-pointer select-none text-[12.5px] font-medium text-muted hover:text-ink">
              管理员初始化令牌（仅第一位管理员需要）
            </summary>
            <div className="mt-3">
              <input
                name="admin_setup_token"
                type="password"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                className={input}
                placeholder="ADMIN_SETUP_TOKEN（可选）"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-faint">
                仅当服务端配置了 <code className="font-mono">ADMIN_SETUP_TOKEN</code> 且系统尚无管理员时生效；普通用户留空即可。
              </p>
            </div>
          </details>

          <button
            type="submit"
            disabled={busy}
            className="h-[42px] w-full rounded-xl bg-ink px-5 text-[14px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "注册中…" : "注册并登录"}
          </button>
          <p className="text-center text-[12.5px] text-muted">
            已有账号？{" "}
            <button type="button" onClick={() => switchTab("login")} className="font-semibold text-accent hover:underline">
              直接登录
            </button>
          </p>
        </form>
      )}

      <p className="mt-5 border-t border-line pt-4 text-[11.5px] leading-relaxed text-faint">
        账号是可选的：浏览、搜索、订阅都不需要登录；登录后可以发组队帖、提交作品时绑定作者身份，并在「我的账号」查看通知与内容。你也可以随时{" "}
        <Link href="/" className="font-medium text-accent hover:underline">
          先随便看看
        </Link>
        。
      </p>
    </div>
  );
}

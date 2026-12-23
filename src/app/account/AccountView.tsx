"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { notifyAuthChanged } from "@/components/UserMenu";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

export interface AccountUser {
  id: number;
  handle: string;
  display_name: string;
  role: string;
  email: string | null;
  bio: string | null;
  city: string | null;
  skills: string | null;
  website: string | null;
  created_at: string;
  banned_until: string | null;
}

export interface MyTeamPost {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  role: string | null;
  skills: string | null;
  looking_for: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

export interface MyProject {
  id: number;
  title: string;
  team_name: string | null;
  summary: string | null;
  tags: string[];
  event_title: string | null;
  event_slug: string | null;
  status: string;
  created_at: string;
}

export interface MySubmission {
  id: number;
  title: string;
  status: string;
  official_url: string | null;
  created_at: string;
}

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

type Notice = { ok: boolean; message: string } | null;

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function monogram(name: string): string {
  const s = name.trim();
  if (!s) return "H";
  return s.slice(0, 1).toUpperCase();
}

function Section({ kicker, title, desc, children, id }: { kicker: string; title: string; desc?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">{kicker}</div>
      <h2 className="mt-1 text-[18px] font-bold tracking-[-0.02em]">{title}</h2>
      {desc ? <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{desc}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const SUBMISSION_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "待审核", cls: "bg-amber-soft text-amber" },
  approved: { label: "已采纳", cls: "bg-green-soft text-green" },
  accepted: { label: "已采纳", cls: "bg-green-soft text-green" },
  rejected: { label: "未采纳", cls: "bg-ink-soft text-muted" },
  duplicate: { label: "重复", cls: "bg-ink-soft text-muted" },
};

export function AccountView({
  user,
  teamPosts,
  projects,
  submissions,
  initialUnread,
}: {
  user: AccountUser;
  teamPosts: MyTeamPost[];
  projects: MyProject[];
  submissions: MySubmission[];
  initialUnread?: number;
}) {
  const router = useRouter();

  // --- profile ---
  const [profile, setProfile] = useState({
    display_name: user.display_name,
    city: user.city ?? "",
    bio: user.bio ?? "",
    skills: user.skills ?? "",
    website: user.website ?? "",
  });
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<Notice>(null);
  const [currentUser, setCurrentUser] = useState<AccountUser>(user);

  useEffect(() => {
    setCurrentUser(user);
    setProfile({
      display_name: user.display_name,
      city: user.city ?? "",
      bio: user.bio ?? "",
      skills: user.skills ?? "",
      website: user.website ?? "",
    });
  }, [user]);

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (profileBusy) return;
    setProfileNotice(null);
    if (!profile.display_name.trim()) {
      setProfileNotice({ ok: false, message: "昵称不能为空" });
      return;
    }
    const website = profile.website.trim();
    if (website && !/^https?:\/\/\S+$/i.test(website)) {
      setProfileNotice({ ok: false, message: "个人主页需为 http/https 链接，例如 https://github.com/you" });
      return;
    }
    setProfileBusy(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          display_name: profile.display_name.trim(),
          city: profile.city.trim(),
          bio: profile.bio.trim(),
          skills: profile.skills.trim(),
          website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; user?: AccountUser; error?: string };
      if (!res.ok || !data.ok || !data.user) {
        setProfileNotice({ ok: false, message: data.error ?? `保存失败（HTTP ${res.status}）` });
        return;
      }
      setCurrentUser(data.user);
      setProfile({
        display_name: data.user.display_name,
        city: data.user.city ?? "",
        bio: data.user.bio ?? "",
        skills: data.user.skills ?? "",
        website: data.user.website ?? "",
      });
      setProfileNotice({ ok: true, message: "资料已保存。" });
      router.refresh();
    } catch {
      setProfileNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setProfileBusy(false);
    }
  }

  // --- password ---
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwNotice, setPwNotice] = useState<Notice>(null);

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pwBusy) return;
    setPwNotice(null);
    if (pw.next.length < 8) {
      setPwNotice({ ok: false, message: "新密码至少 8 位" });
      return;
    }
    if (pw.next !== pw.confirm) {
      setPwNotice({ ok: false, message: "两次输入的新密码不一致" });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ current: pw.current, next: pw.next }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPwNotice({ ok: false, message: data.error ?? `修改失败（HTTP ${res.status}）` });
        return;
      }
      setPw({ current: "", next: "", confirm: "" });
      setPwNotice({ ok: true, message: "密码已修改。其他设备上的登录已全部退出，当前设备保持登录。" });
    } catch {
      setPwNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setPwBusy(false);
    }
  }

  // --- notifications ---
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(initialUnread ?? 0);
  const [notifLoading, setNotifLoading] = useState(true);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [notifBusy, setNotifBusy] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setNotifError(null);
    try {
      const res = await fetch("/api/notifications", { credentials: "same-origin", cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; items?: NotificationItem[]; unread?: number; error?: string };
      if (!res.ok || !data.ok || !Array.isArray(data.items)) {
        setNotifError(data.error ?? `加载通知失败（HTTP ${res.status}）`);
        return;
      }
      setNotifications(data.items);
      setUnread(typeof data.unread === "number" ? data.unread : 0);
    } catch {
      setNotifError("网络异常，无法加载通知");
    } finally {
      setNotifLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  async function markNotification(action: "read" | "read_all", id?: number) {
    if (notifBusy) return;
    setNotifBusy(id ? `read:${id}` : "read_all");
    setNotifError(null);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(id ? { action, id } : { action }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; unread?: number; error?: string };
      if (!res.ok || !data.ok) {
        setNotifError(data.error ?? `操作失败（HTTP ${res.status}）`);
        return;
      }
      const now = new Date().toISOString();
      if (action === "read" && id) {
        setNotifications((list) => list.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: now } : n)));
      } else {
        setNotifications((list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
      }
      setUnread(typeof data.unread === "number" ? data.unread : 0);
    } catch {
      setNotifError("网络异常，请稍后重试");
    } finally {
      setNotifBusy(null);
    }
  }

  // --- logout ---
  const [logoutBusy, setLogoutBusy] = useState(false);
  async function logout() {
    if (logoutBusy) return;
    setLogoutBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      /* even if the request fails, send the user home and let the server cookie decide */
    } finally {
      notifyAuthChanged();
      router.push("/");
      router.refresh();
    }
  }

  const skillsList = (currentUser.skills ?? "")
    .split(/[,，、;；\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="space-y-5 pb-12">
      {/* Identity header */}
      <header className="rounded-card border border-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-ink text-[22px] font-bold text-accent">
              {monogram(currentUser.display_name || currentUser.handle)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="break-words text-[22px] font-bold tracking-[-0.02em] sm:text-[26px]">{currentUser.display_name}</h1>
                {currentUser.role === "admin" ? (
                  <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">管理员</span>
                ) : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted">
                <span className="font-mono">@{currentUser.handle}</span>
                <span aria-hidden>·</span>
                <span>{currentUser.email ?? "未绑定邮箱"}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/u/${currentUser.handle}`}
              className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-ink"
            >
              查看公开主页
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              disabled={logoutBusy}
              className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-60"
            >
              {logoutBusy ? "退出中…" : "退出登录"}
            </button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            { label: "组队帖", value: teamPosts.length },
            { label: "作品", value: projects.length },
            { label: "提交赛事", value: submissions.length },
            { label: "未读通知", value: unread },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-line bg-paper/60 px-3 py-2">
              <div className="tabular text-[20px] font-bold leading-tight">{s.value}</div>
              <div className="text-[11.5px] text-faint">{s.label}</div>
            </div>
          ))}
        </div>
        {currentUser.banned_until && Date.parse(currentUser.banned_until) > Date.now() ? (
          <p className="mt-3 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">
            账号暂停使用至 {fmtTime(currentUser.banned_until)}。
          </p>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Profile */}
        <Section kicker="Profile · 个人资料" title="编辑资料" desc="这些信息会展示在你的公开主页 /u/ 与组队帖作者处，方便队友了解你。">
          <form onSubmit={saveProfile} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-semibold">昵称</span>
                <input
                  value={profile.display_name}
                  onChange={(e) => setProfile((p) => ({ ...p, display_name: e.target.value }))}
                  className={input}
                  maxLength={40}
                  required
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-semibold">城市</span>
                <input
                  value={profile.city}
                  onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                  className={input}
                  placeholder="例如：上海"
                  maxLength={40}
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-semibold">技能</span>
              <input
                value={profile.skills}
                onChange={(e) => setProfile((p) => ({ ...p, skills: e.target.value }))}
                className={input}
                placeholder="前端, 后端, AI Agent, 设计（用逗号分隔）"
                maxLength={200}
              />
              {skillsList.length > 0 ? (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {skillsList.slice(0, 12).map((s) => (
                    <span key={s} className="rounded-full border border-line bg-paper px-2 py-0.5 font-mono text-[11px] text-muted">{s}</span>
                  ))}
                </span>
              ) : null}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-semibold">个人主页</span>
              <input
                value={profile.website}
                onChange={(e) => setProfile((p) => ({ ...p, website: e.target.value }))}
                className={input}
                placeholder="https://github.com/you"
                inputMode="url"
                maxLength={200}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-semibold">自我介绍</span>
              <textarea
                value={profile.bio}
                onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))}
                rows={4}
                className={textarea}
                placeholder="你在做什么、参加过哪些黑客松、想找什么样的队友…"
                maxLength={400}
              />
              <span className="mt-1 block text-right font-mono text-[11px] text-faint">{profile.bio.length}/400</span>
            </label>
            {profileNotice ? (
              <p role={profileNotice.ok ? "status" : "alert"} className={`rounded-xl border px-3 py-2 text-[13px] font-medium ${profileNotice.ok ? "border-line bg-green-soft text-green" : "border-accent/30 bg-accent-soft text-accent"}`}>
                {profileNotice.message}
              </p>
            ) : null}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileBusy}
                className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                {profileBusy ? "保存中…" : "保存资料"}
              </button>
            </div>
          </form>
        </Section>

        {/* Password */}
        <Section kicker="Security · 账号安全" title="修改密码" desc="修改成功后，其他设备上的登录会话将全部失效，当前设备会自动重新登录。">
          <form onSubmit={changePassword} className="space-y-4" noValidate>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-semibold">当前密码</span>
              <input
                type="password"
                value={pw.current}
                onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))}
                className={input}
                autoComplete="current-password"
                required
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-semibold">新密码</span>
                <input
                  type="password"
                  value={pw.next}
                  onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))}
                  className={input}
                  placeholder="至少 8 位"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-semibold">确认新密码</span>
                <input
                  type="password"
                  value={pw.confirm}
                  onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))}
                  className={input}
                  autoComplete="new-password"
                  required
                />
              </label>
            </div>
            {pwNotice ? (
              <p role={pwNotice.ok ? "status" : "alert"} className={`rounded-xl border px-3 py-2 text-[13px] font-medium ${pwNotice.ok ? "border-line bg-green-soft text-green" : "border-accent/30 bg-accent-soft text-accent"}`}>
                {pwNotice.message}
              </p>
            ) : null}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={pwBusy || !pw.current || !pw.next}
                className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pwBusy ? "提交中…" : "修改密码"}
              </button>
            </div>
          </form>
        </Section>
      </div>

      {/* Notifications */}
      <Section
        id="notifications"
        kicker="Inbox · 站内通知"
        title={`通知${unread > 0 ? `（${unread} 条未读）` : ""}`}
        desc="审核结果、举报处理和管理员消息会出现在这里。"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11.5px] text-faint">最近 50 条</span>
          <div className="flex items-center gap-2">
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => void markNotification("read_all")}
                disabled={notifBusy !== null}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink disabled:opacity-60"
              >
                {notifBusy === "read_all" ? "处理中…" : "全部标为已读"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setNotifLoading(true);
                void loadNotifications();
              }}
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-ink hover:text-ink"
            >
              刷新
            </button>
          </div>
        </div>
        {notifError ? (
          <p role="alert" className="mt-3 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{notifError}</p>
        ) : null}
        {notifLoading ? (
          <p className="mt-3 text-[13px] text-muted">正在加载通知…</p>
        ) : notifications.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-paper/60 px-4 py-6 text-center text-[13px] text-faint">暂时没有通知。</p>
        ) : (
          <ul className="mt-3 divide-y divide-line/70 rounded-xl border border-line">
            {notifications.map((n) => (
              <li key={n.id} className={`flex flex-wrap items-start justify-between gap-3 px-3.5 py-3 ${n.read_at ? "" : "bg-accent-soft/40"}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.read_at ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label="未读" /> : null}
                    <span className="break-words text-[14px] font-semibold text-ink">{n.title}</span>
                  </div>
                  {n.body ? <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-relaxed text-muted">{n.body}</p> : null}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-faint">
                    <span>{fmtTime(n.created_at)}</span>
                    {n.link ? (
                      <Link href={n.link} className="font-sans font-semibold text-accent hover:underline">
                        查看详情 →
                      </Link>
                    ) : null}
                  </div>
                </div>
                {!n.read_at ? (
                  <button
                    type="button"
                    onClick={() => void markNotification("read", n.id)}
                    disabled={notifBusy !== null}
                    className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink transition-colors hover:border-ink disabled:opacity-60"
                  >
                    {notifBusy === `read:${n.id}` ? "…" : "标为已读"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* My content */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section kicker="Team Up · 组队帖" title={`我的组队帖（${teamPosts.length}）`} desc="最近 20 条。已关闭或赛事结束的帖子不会出现在公开列表。">
          {teamPosts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-paper/60 px-4 py-6 text-center text-[13px] text-faint">
              还没有发布过组队帖。{" "}
              <Link href="/teams" className="font-semibold text-accent hover:underline">去找队友 →</Link>
            </p>
          ) : (
            <ul className="space-y-2.5">
              {teamPosts.map((p) => (
                <li key={p.id} className="rounded-xl border border-line bg-paper/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${p.status === "open" ? "bg-green-soft text-green" : "bg-ink-soft text-muted"}`}>
                      {p.status === "open" ? "招募中" : p.status === "closed" ? "已关闭" : p.status === "hidden" ? "已隐藏" : p.status}
                    </span>
                    <Link href={`/events/${p.event_slug}/team`} className="min-w-0 truncate text-[13.5px] font-semibold text-ink hover:text-accent hover:underline">
                      {p.event_title}
                    </Link>
                    <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(p.created_at)}</span>
                  </div>
                  {p.role || p.skills ? (
                    <p className="mt-2 text-[12.5px] text-muted">
                      {p.role ? <span>角色：{p.role}</span> : null}
                      {p.role && p.skills ? <span className="mx-1.5 text-faint" aria-hidden>·</span> : null}
                      {p.skills ? <span>技能：{p.skills}</span> : null}
                    </p>
                  ) : null}
                  {p.looking_for ? <p className="mt-1.5 text-[13px] leading-relaxed text-ink">想找：{p.looking_for}</p> : null}
                  {p.message ? <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{p.message}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-3 text-[12.5px]">
                    <Link href={`/events/${p.event_slug}/team`} className="font-semibold text-accent hover:underline">查看组队页 →</Link>
                    <Link href={`/events/${p.event_slug}`} className="text-muted hover:text-ink">赛事详情</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section kicker="Projects · 作品" title={`我的作品（${projects.length}）`} desc="最近 20 条已发布作品。编辑或删除需要作品创建时返回的 owner_token。">
          {projects.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-paper/60 px-4 py-6 text-center text-[13px] text-faint">
              还没有提交过作品。{" "}
              <Link href="/projects" className="font-semibold text-accent hover:underline">去展示作品 →</Link>
            </p>
          ) : (
            <ul className="space-y-2.5">
              {projects.map((p) => (
                <li key={p.id} className="rounded-xl border border-line bg-paper/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.status !== "published" ? (
                      <span className="rounded-md bg-ink-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">{p.status === "hidden" ? "已隐藏" : p.status}</span>
                    ) : null}
                    <Link href={`/projects/${p.id}`} className="min-w-0 break-words text-[14px] font-semibold text-ink hover:text-accent hover:underline">
                      {p.title}
                    </Link>
                    <span className="ml-auto font-mono text-[11px] text-faint">{fmtTime(p.created_at)}</span>
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted">
                    {p.event_title ?? "未关联赛事"}
                    {p.team_name ? <span> · 团队 {p.team_name}</span> : null}
                  </p>
                  {p.summary ? <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted">{p.summary}</p> : null}
                  {p.tags.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {p.tags.slice(0, 6).map((t) => (
                        <span key={t} className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-muted">#{t}</span>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section kicker="Submissions · 提交赛事" title={`我提交的赛事（${submissions.length}）`} desc="最近 20 条提交记录及其审核状态。">
        {submissions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line bg-paper/60 px-4 py-6 text-center text-[13px] text-faint">
            还没有提交过赛事。{" "}
            <Link href="/submit" className="font-semibold text-accent hover:underline">提交一场赛事 →</Link>
          </p>
        ) : (
          <ul className="divide-y divide-line/70 rounded-xl border border-line">
            {submissions.map((s) => {
              const st = SUBMISSION_STATUS[s.status] ?? { label: s.status, cls: "bg-ink-soft text-muted" };
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-2 px-3.5 py-3">
                  <span className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                  <span className="min-w-0 flex-1 break-words text-[13.5px] font-medium text-ink">{s.title}</span>
                  <span className="font-mono text-[11px] text-faint">{fmtTime(s.created_at)}</span>
                  {s.official_url ? (
                    <a href={s.official_url} target="_blank" rel="noopener noreferrer nofollow" className="text-[12.5px] font-semibold text-accent hover:underline">
                      官方链接 ↗
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

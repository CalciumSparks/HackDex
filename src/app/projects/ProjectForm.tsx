"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { PickerEvent, ProjectView } from "@/lib/community";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

const MAX = {
  title: 120,
  team_name: 80,
  members: 200,
  summary: 2000,
  repo_url: 500,
  demo_url: 500,
  cover_image: 500,
  tags: 200,
  contact: 120,
} as const;

type FormKey = keyof typeof MAX;
type FormState = Record<FormKey, string>;

const EMPTY: FormState = {
  title: "",
  team_name: "",
  members: "",
  summary: "",
  repo_url: "",
  demo_url: "",
  cover_image: "",
  tags: "",
  contact: "",
};

export function ownerTokenKey(id: number): string {
  return `hackdex:project-owner:${id}`;
}

/** Parse comma / whitespace separated tags the same way the server does (preview only). */
function splitTags(raw: string): string[] {
  const out: string[] = [];
  for (const item of raw.split(/[\s,，、;；]+/)) {
    const t = item.replace(/^#+/, "").trim().toLowerCase();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export interface ProjectFormUser {
  id: number;
  display_name: string;
  handle: string;
}

export function ProjectForm({
  events,
  defaultEventId,
  defaultEventTitle,
  currentUser = null,
  loginNext,
}: {
  events: PickerEvent[];
  /** Pre-selected event when the form is embedded on an event-scoped page. */
  defaultEventId?: number;
  defaultEventTitle?: string;
  /** Signed-in account (null / omitted → anonymous submit with owner_token). */
  currentUser?: ProjectFormUser | null;
  loginNext?: string;
}) {
  const [loginHref, setLoginHref] = useState<string>(loginNext ? `/login?next=${encodeURIComponent(loginNext)}` : "/login");
  const [form, setForm] = useState<FormState>(EMPTY);
  const [eventId, setEventId] = useState<string>(defaultEventId ? String(defaultEventId) : "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [created, setCreated] = useState<{ id: number; token: string; title: string } | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [loaded, setLoaded] = useState(false);

  // If a previous submit in this browser saved a token, show it so the user never loses it.
  useEffect(() => {
    setLoaded(true);
    if (!loginNext) {
      try {
        setLoginHref(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      } catch {
        /* ignore */
      }
    }
    try {
      const last = localStorage.getItem("hackdex:project-last");
      if (last) {
        const parsed = JSON.parse(last) as { id?: number; token?: string; title?: string };
        if (parsed && typeof parsed.id === "number" && typeof parsed.token === "string") {
          const stored = localStorage.getItem(ownerTokenKey(parsed.id));
          setCreated({ id: parsed.id, token: stored ?? parsed.token, title: parsed.title ?? "" });
        }
      }
    } catch {
      /* ignore storage errors */
    }
  }, []);

  function field(key: FormKey, value: string) {
    setForm((f) => ({ ...f, [key]: value.slice(0, MAX[key]) }));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    const title = form.title.trim();
    const summary = form.summary.trim();
    const repoUrl = form.repo_url.trim();
    const demoUrl = form.demo_url.trim();
    const coverImage = form.cover_image.trim();
    const contact = currentUser ? "" : form.contact.trim();
    const tags = splitTags(form.tags);

    if (title.length < 2) return setNotice({ ok: false, message: "请填写项目名称（至少 2 个字）" });
    if (summary && summary.length < 10) return setNotice({ ok: false, message: "项目简介至少 10 个字，或者留空" });
    if (summary.length > MAX.summary) return setNotice({ ok: false, message: `项目简介不能超过 ${MAX.summary} 个字符` });
    if (repoUrl && (!isHttpUrl(repoUrl) || repoUrl.length > 500)) return setNotice({ ok: false, message: "代码仓库链接需为 http/https 地址" });
    if (demoUrl && (!isHttpUrl(demoUrl) || demoUrl.length > 500)) return setNotice({ ok: false, message: "Demo 链接需为 http/https 地址" });
    if (coverImage && (!isHttpUrl(coverImage) || coverImage.length > 500)) return setNotice({ ok: false, message: "封面图链接需为 http/https 地址" });
    if (contact && /[<>]/.test(contact)) return setNotice({ ok: false, message: "联系方式请填写纯文本（不要包含 < > 符号）" });
    if (tags.length > 10) return setNotice({ ok: false, message: "标签最多 10 个" });
    if (tags.some((t) => t.length > 24)) return setNotice({ ok: false, message: "单个标签不能超过 24 个字符" });

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          team_name: form.team_name.trim() || undefined,
          members: form.members.trim() || undefined,
          summary: summary || undefined,
          repo_url: repoUrl || undefined,
          demo_url: demoUrl || undefined,
          cover_image: coverImage || undefined,
          tags: tags.length ? tags : undefined,
          contact: contact || undefined,
          event_id: eventId ? Number(eventId) : undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: number; owner_token?: string; error?: string };
      if (res.ok && data.ok && data.id && data.owner_token) {
        try {
          localStorage.setItem(ownerTokenKey(data.id), data.owner_token);
          localStorage.setItem("hackdex:project-last", JSON.stringify({ id: data.id, token: data.owner_token, title }));
        } catch {
          /* private mode / storage full: the token is still shown inline below */
        }
        setCreated({ id: data.id, token: data.owner_token, title });
        setForm(EMPTY);
        setNotice({
          ok: true,
          message: currentUser
            ? `作品已发布，并已关联到 @${currentUser.handle}。你可以在「我的作品」中编辑或删除它。`
            : "作品已发布！请保存下面的 owner_token，编辑或删除作品时要用到它。",
        });
      } else {
        setNotice({ ok: false, message: data.error ?? `提交失败（${res.status}），请稍后重试` });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-bold tracking-[-0.02em]">提交作品</h2>
        <span className="font-mono text-[11px] text-faint">{currentUser ? `以 @${currentUser.handle} 身份发布` : "可匿名 · 发布即公开"}</span>
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
        {currentUser ? (
          <>
            做完黑客松项目？把它挂到作品展示里，附上仓库 / Demo / 简介。发布后会关联到你的账号，可在{" "}
            <Link href="/account" className="font-semibold text-accent hover:underline">我的作品</Link> 中编辑或删除。
          </>
        ) : (
          <>
            做完黑客松项目？把它挂到作品展示里，附上仓库 / Demo / 简介。发布后会返回一枚 <code className="font-mono text-[11.5px]">owner_token</code>，编辑或删除时需要它。
          </>
        )}
      </p>

      {!currentUser && !created ? (
        <p className="mt-2 rounded-xl bg-ink-soft px-3 py-2 text-[12.5px] leading-relaxed text-muted">
          已有账号？{" "}
          <Link href={loginHref} className="font-semibold text-accent hover:underline">登录</Link>{" "}
          后提交的作品会关联到你的主页「我的作品」，不必再保存 owner_token。
        </p>
      ) : null}

      {notice ? (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-medium ${
            notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"
          }`}
        >
          {notice.message}
        </p>
      ) : null}

      {created ? (
        <div className="mt-3 rounded-card border border-line bg-paper p-3.5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13.5px] font-bold text-ink">你的作品已上线{created.title ? `：${created.title}` : ""}</span>
            <Link href={`/projects/${created.id}`} className="text-[13px] font-semibold text-accent hover:underline">
              打开作品页 →
            </Link>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {currentUser ? (
              <>
                作品已关联到你的账号，可在 <Link href="/account" className="font-semibold text-accent hover:underline">我的作品</Link> 中管理。这串{" "}
                <b className="font-semibold text-ink">owner_token</b> 也已保存在本机浏览器里，作为备用凭证：
              </>
            ) : (
              <>请保存这串 <b className="font-semibold text-ink">owner_token</b>（已尝试保存在本机浏览器里，换设备 / 清缓存后需要手动粘贴）：</>
            )}
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={created.token}
              aria-label="owner_token"
              onFocus={(e) => e.currentTarget.select()}
              className="h-[38px] w-full min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 font-mono text-[12px] text-ink"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(created.token);
                  setNotice({ ok: true, message: "已复制 owner_token 到剪贴板" });
                } catch {
                  setNotice({ ok: false, message: "复制失败，请手动选中复制" });
                }
              }}
              className="h-[38px] shrink-0 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
            >
              复制
            </button>
          </div>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="项目名称" required hint="2–120 字">
            <input
              name="title"
              value={form.title}
              onChange={(e) => field("title", e.target.value)}
              required
              minLength={2}
              maxLength={MAX.title}
              className={input}
              placeholder="例如：EcoLoop · 碳足迹追踪助手"
            />
          </Field>
          <Field label="关联赛事" hint={defaultEventId ? "已固定为当前赛事" : "可选，方便按赛事筛选"}>
            {defaultEventId ? (
              <>
                <input type="hidden" name="event_id" value={defaultEventId} />
                <input value={defaultEventTitle ?? `赛事 #${defaultEventId}`} readOnly className={`${input} text-muted`} aria-label="关联赛事" />
              </>
            ) : (
              <select name="event_id" value={eventId} onChange={(e) => setEventId(e.target.value)} className={input} aria-label="关联赛事">
                <option value="">不关联赛事（通用作品）</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                    {ev.start_date ? ` · ${ev.start_date}` : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="团队名称" hint="可选">
            <input
              name="team_name"
              value={form.team_name}
              onChange={(e) => field("team_name", e.target.value)}
              maxLength={MAX.team_name}
              className={input}
              placeholder="队名 / 团队"
            />
          </Field>
          <Field label="成员" hint="可选 · 用逗号分隔">
            <input
              name="members"
              value={form.members}
              onChange={(e) => field("members", e.target.value)}
              maxLength={MAX.members}
              className={input}
              placeholder="小林、Alex、Mia"
            />
          </Field>
        </div>

        <Field label="项目简介" hint="可选 · 至少 10 字，最多 2000 字">
          <textarea
            name="summary"
            value={form.summary}
            onChange={(e) => field("summary", e.target.value)}
            rows={4}
            maxLength={MAX.summary}
            className={textarea}
            placeholder="一句话 + 核心亮点：解决什么问题、用了什么技术、做出了什么效果。"
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="代码仓库链接" hint="可选 · http(s)">
            <input
              name="repo_url"
              value={form.repo_url}
              onChange={(e) => field("repo_url", e.target.value)}
              maxLength={MAX.repo_url}
              className={input}
              placeholder="https://github.com/..."
              inputMode="url"
            />
          </Field>
          <Field label="Demo / 作品链接" hint="可选 · http(s)">
            <input
              name="demo_url"
              value={form.demo_url}
              onChange={(e) => field("demo_url", e.target.value)}
              maxLength={MAX.demo_url}
              className={input}
              placeholder="https://your-demo.example.com"
              inputMode="url"
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="封面图链接" hint="可选 · http(s)">
            <input
              name="cover_image"
              value={form.cover_image}
              onChange={(e) => field("cover_image", e.target.value)}
              maxLength={MAX.cover_image}
              className={input}
              placeholder="https://... 截图 / 封面"
              inputMode="url"
            />
          </Field>
          <Field label="标签" hint="可选 · 逗号或空格分隔，最多 10 个">
            <input
              name="tags"
              value={form.tags}
              onChange={(e) => field("tags", e.target.value)}
              maxLength={MAX.tags}
              className={input}
              placeholder="ai, nextjs, agent"
            />
          </Field>
        </div>
        {form.tags.trim() ? (
          <div className="-mt-1 flex flex-wrap items-center gap-1">
            {splitTags(form.tags).slice(0, 12).map((t) => (
              <span key={t} className={`rounded-full px-2 py-0.5 font-mono text-[11px] ${t.length > 24 ? "bg-accent-soft text-accent" : "bg-ink-soft text-muted"}`}>
                #{t}
              </span>
            ))}
            {splitTags(form.tags).length > 10 ? <span className="font-mono text-[11px] text-accent">超过 10 个，请删减</span> : null}
          </div>
        ) : null}

        {currentUser ? (
          <div className="rounded-xl bg-paper px-3 py-2 text-[12.5px] leading-relaxed text-muted">
            已以 <span className="font-semibold text-ink">@{currentUser.handle}</span> 身份发布，读者可在作品页点击作者主页联系你，无需填写联系方式。
          </div>
        ) : (
          <Field label="联系方式" hint="可选 · 公开可见，最多 120 字（纯文本）">
            <input
              name="contact"
              value={form.contact}
              onChange={(e) => field("contact", e.target.value)}
              maxLength={MAX.contact}
              className={input}
              placeholder="邮箱 / X / GitHub 用户名"
            />
          </Field>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={busy}
            className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "提交中…" : "发布作品"}
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY);
              setNotice(null);
            }}
            className="h-[38px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink"
          >
            清空
          </button>
          <span className="text-[11.5px] text-faint">提交即表示同意公开展示项目信息与链接。</span>
        </div>
      </form>

      {/* Manage an earlier submission from this browser */}
      {loaded ? (
        <details className="mt-4 border-t border-line pt-3 text-[12.5px] text-muted">
          <summary className="cursor-pointer select-none font-semibold text-ink">已提交过作品？用 owner_token 管理</summary>
          <p className="mt-2 leading-relaxed">
            在作品页输入 <code className="font-mono text-[11.5px]">owner_token</code> 即可编辑或删除。也可以把 token 粘贴到这里，直接打开对应的作品页：
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value.trim())}
              placeholder="粘贴 owner_token"
              aria-label="已有 owner_token"
              className={`${input} font-mono text-[12px]`}
            />
            <ManageByToken token={tokenInput} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * The owner_token alone does not encode the project id, so we look the project up by asking
 * the user for the id too. Keep it simple: accept "id:token" or a URL "/projects/123" + token.
 */
function ManageByToken({ token }: { token: string }) {
  const [idText, setIdText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<number | null>(null);

  async function go() {
    const id = Number(idText);
    if (!Number.isInteger(id) || id <= 0) return setErr("请填写作品编号（作品页网址 /projects/ 后面的数字）");
    if (!token) return setErr("请粘贴 owner_token");
    setBusy(true);
    setErr(null);
    setFound(null);
    try {
      // Validate the token without mutating anything: PATCH with an empty patch fails validation
      // AFTER the ownership check, so 403 means wrong token and 400/200 means the token is valid.
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner_token: token }),
      });
      if (res.status === 403) return setErr("owner_token 与该作品不匹配");
      if (res.status === 404) return setErr("作品不存在（编号是否正确？）");
      // 400 (no fields to update) or 200 means the token passed the ownership check.
      try {
        localStorage.setItem(ownerTokenKey(id), token);
      } catch {
        /* ignore */
      }
      setFound(id);
    } catch {
      setErr("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (found) {
    return (
      <Link
        href={`/projects/${found}?manage=1`}
        className="inline-flex h-[40px] shrink-0 items-center justify-center rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent"
      >
        打开作品 #{found} 管理 →
      </Link>
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        value={idText}
        onChange={(e) => {
          const v = e.target.value.trim().replace(/^.*\/projects\//, "").replace(/[^\d].*$/, "");
          setIdText(v);
          setErr(null);
        }}
        placeholder="作品编号，如 12"
        inputMode="numeric"
        aria-label="作品编号"
        className={`${input} sm:w-[120px]`}
      />
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="h-[40px] shrink-0 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink disabled:opacity-60"
      >
        {busy ? "校验中…" : "校验并打开"}
      </button>
      {err ? <span role="alert" className="self-center text-[12.5px] font-medium text-accent">{err}</span> : null}
    </div>
  );
}

function Field({ label, required = false, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-ink">
          {label}
          {required ? <span className="ml-0.5 text-accent">*</span> : null}
        </span>
        {hint ? <span className="truncate text-[11.5px] font-normal text-faint">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

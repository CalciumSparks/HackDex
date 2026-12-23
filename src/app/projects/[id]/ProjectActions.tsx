"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProjectView } from "@/lib/community";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

function tokenKey(id: number): string {
  return `hackdex:project-owner:${id}`;
}

interface EditState {
  title: string;
  team_name: string;
  members: string;
  summary: string;
  repo_url: string;
  demo_url: string;
  cover_image: string;
  tags: string;
}

function toEditState(p: ProjectView): EditState {
  return {
    title: p.title,
    team_name: p.team_name ?? "",
    members: p.members ?? "",
    summary: p.summary ?? "",
    repo_url: p.repo_url ?? "",
    demo_url: p.demo_url ?? "",
    cover_image: p.cover_image ?? "",
    tags: p.tags.join(", "),
  };
}

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Owner-only controls for a project page.
 *  - Signed-in account owners (`canManage`) can edit / delete without any token.
 *  - Anonymous creators use the legacy `owner_token`, saved in localStorage
 *    (`hackdex:project-owner:<id>`) after a submit in this browser or pasted manually.
 */
export function ProjectActions({
  project,
  canManage = false,
  currentUserId = null,
  isAdmin = false,
  signedInHandle = null,
}: {
  project: ProjectView;
  /** true when the signed-in account owns the project or is an admin */
  canManage?: boolean;
  currentUserId?: number | null;
  isAdmin?: boolean;
  signedInHandle?: string | null;
}) {
  const router = useRouter();
  const [token, setToken] = useState<string>("");
  const [loaded, setLoaded] = useState(false);
  const isAccountOwner = Boolean(canManage && currentUserId !== null && project.user_id !== null && project.user_id === currentUserId);
  const canAct = canManage || Boolean(token);
  const [showTokenBox, setShowTokenBox] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<EditState>(() => toEditState(project));
  const [busy, setBusy] = useState<"save" | "delete" | "token" | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setLoaded(true);
    try {
      const t = localStorage.getItem(tokenKey(project.id));
      if (t) setToken(t);
      if (new URLSearchParams(window.location.search).get("manage") === "1") setShowTokenBox(true);
    } catch {
      /* storage blocked */
    }
  }, [project.id]);

  async function saveToken(e: React.FormEvent) {
    e.preventDefault();
    const t = tokenDraft.trim();
    if (!t) return;
    setBusy("token");
    setNotice(null);
    try {
      // A PATCH without any editable fields still runs the ownership check first:
      // 403 = wrong token, 400 (no fields) = token accepted.
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner_token: t }),
      });
      if (res.status === 403) {
        setNotice({ ok: false, message: "owner_token 不正确，请检查是否复制完整" });
        return;
      }
      if (res.status === 404) {
        setNotice({ ok: false, message: "作品不存在" });
        return;
      }
      if (!res.ok && res.status !== 400) {
        setNotice({ ok: false, message: "校验失败，请稍后重试" });
        return;
      }
      try {
        localStorage.setItem(tokenKey(project.id), t);
      } catch {
        /* ignore */
      }
      setToken(t);
      setShowTokenBox(false);
      setTokenDraft("");
      setNotice({ ok: true, message: "已确认作者身份，现在可以编辑或删除作品了。" });
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const s: EditState = {
      title: form.title.trim(),
      team_name: form.team_name.trim(),
      members: form.members.trim(),
      summary: form.summary.trim(),
      repo_url: form.repo_url.trim(),
      demo_url: form.demo_url.trim(),
      cover_image: form.cover_image.trim(),
      tags: form.tags.trim(),
    };
    if (s.title.length < 2) return setNotice({ ok: false, message: "项目名称至少 2 个字" });
    if (s.summary && s.summary.length < 10) return setNotice({ ok: false, message: "项目简介至少 10 个字，或者留空" });
    if (s.repo_url && !isHttpUrl(s.repo_url)) return setNotice({ ok: false, message: "代码仓库链接需为 http/https 地址" });
    if (s.demo_url && !isHttpUrl(s.demo_url)) return setNotice({ ok: false, message: "Demo 链接需为 http/https 地址" });
    if (s.cover_image && !isHttpUrl(s.cover_image)) return setNotice({ ok: false, message: "封面图链接需为 http/https 地址" });

    setBusy("save");
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(canManage ? {} : { owner_token: token }),
          title: s.title,
          team_name: s.team_name || null,
          members: s.members || null,
          summary: s.summary || null,
          repo_url: s.repo_url || null,
          demo_url: s.demo_url || null,
          cover_image: s.cover_image || null,
          tags: s.tags,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setNotice({ ok: true, message: "已保存修改。" });
        setEditing(false);
        router.refresh();
      } else {
        setNotice({ ok: false, message: data.error ?? "保存失败，请稍后重试" });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (busy) return;
    if (!window.confirm(`确定删除作品「${project.title}」吗？此操作不可恢复。`)) return;
    setBusy("delete");
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(canManage ? {} : { owner_token: token }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        try {
          localStorage.removeItem(tokenKey(project.id));
          const last = localStorage.getItem("hackdex:project-last");
          if (last) {
            const parsed = JSON.parse(last) as { id?: number };
            if (parsed.id === project.id) localStorage.removeItem("hackdex:project-last");
          }
        } catch {
          /* ignore */
        }
        router.push(project.event_slug ? `/events/${project.event_slug}/projects` : "/projects");
        router.refresh();
      } else {
        setNotice({ ok: false, message: data.error ?? "删除失败，请稍后重试" });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(null);
    }
  }

  function field(key: keyof EditState, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  if (!loaded) return null;

  const tokenForm = showTokenBox ? (
    <form onSubmit={saveToken} className="mt-3 flex flex-col gap-2 sm:flex-row" noValidate>
      <input
        value={tokenDraft}
        onChange={(e) => setTokenDraft(e.target.value.trim())}
        placeholder="粘贴提交作品时返回的 owner_token"
        aria-label="owner_token"
        className={`${input} font-mono text-[12.5px]`}
      />
      <button
        type="submit"
        disabled={busy === "token" || !tokenDraft}
        className="h-[40px] shrink-0 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60"
      >
        {busy === "token" ? "校验中…" : "确认作者身份"}
      </button>
      <button
        type="button"
        onClick={() => setShowTokenBox(false)}
        className="h-[40px] shrink-0 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink"
      >
        取消
      </button>
    </form>
  ) : null;

  if (!canAct) {
    return (
      <div className="rounded-card border border-line bg-paper p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12.5px] text-muted">
            这是你提交的作品？在提交作品的浏览器里会自动识别作者身份，也可以手动粘贴 <span className="font-mono text-[11.5px]">owner_token</span> 来编辑或删除。
            {project.user_id && project.author_handle ? (
              <>
                {" "}这个作品关联的账号是{" "}
                <Link href={`/u/${project.author_handle}`} className="font-semibold text-accent hover:underline">
                  @{project.author_handle}
                </Link>
                {signedInHandle && signedInHandle !== project.author_handle ? (
                  <>
                    ，你当前登录的是 <span className="font-mono text-[11.5px]">@{signedInHandle}</span>（不是作者账号）。
                  </>
                ) : (
                  <>，登录该账号即可直接管理。</>
                )}
              </>
            ) : (
              <>
                {" "}当前作品为匿名提交，<Link href={`/login?next=${encodeURIComponent(`/projects/${project.id}`)}`} className="font-semibold text-accent hover:underline">登录</Link>后也无法自动认领，请使用提交时保存的 owner_token。
              </>
            )}
          </p>
          {!showTokenBox ? (
            <button
              type="button"
              onClick={() => setShowTokenBox(true)}
              className="shrink-0 rounded-xl border border-line bg-surface px-3.5 py-1.5 text-[13px] font-semibold hover:border-ink"
            >
              我是作者
            </button>
          ) : null}
        </div>
        {notice ? (
          <p role={notice.ok ? "status" : "alert"} className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-medium ${notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"}`}>
            {notice.message}
          </p>
        ) : null}
        {tokenForm}
      </div>
    );
  }

  return (
    <div className="rounded-card border border-line bg-paper p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-soft px-2.5 py-1 text-[12px] font-semibold text-green">
          <span className="h-1.5 w-1.5 rounded-full bg-green" aria-hidden />
          {isAdmin && !isAccountOwner ? "管理员" : isAccountOwner ? "你是作者" : "已确认作者"}
        </span>
        <span className="font-mono text-[11px] text-faint">
          {isAccountOwner
            ? `已登录 @${signedInHandle ?? ""}`
            : token
              ? "owner_token 已就绪"
              : "管理员模式 · 无需 owner_token"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditing((v) => !v);
              setNotice(null);
              setForm(toEditState(project));
            }}
            className="h-[34px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink"
          >
            {editing ? "收起编辑" : "编辑作品"}
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={busy === "delete"}
            className="h-[34px] rounded-xl border border-accent/40 bg-accent-soft px-3.5 text-[13px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
          >
            {busy === "delete" ? "删除中…" : "删除"}
          </button>
        </div>
      </div>

      {notice ? (
        <p role={notice.ok ? "status" : "alert"} className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-medium ${notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"}`}>
          {notice.message}
        </p>
      ) : null}

      {editing ? (
        <form onSubmit={saveEdit} className="mt-4 space-y-3 border-t border-line pt-4" noValidate>
          {isAccountOwner ? (
            <p className="text-[12px] leading-relaxed text-faint">
              修改会直接生效并公开展示；如需下架作品，请使用「删除」。
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">项目名称<span className="ml-0.5 text-accent">*</span></span>
              <input value={form.title} onChange={(e) => field("title", e.target.value)} required minLength={2} maxLength={120} className={input} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">团队名称</span>
              <input value={form.team_name} onChange={(e) => field("team_name", e.target.value)} maxLength={80} className={input} />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-ink">成员</span>
            <input value={form.members} onChange={(e) => field("members", e.target.value)} maxLength={200} className={input} placeholder="用逗号分隔" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-ink">项目简介</span>
            <textarea value={form.summary} onChange={(e) => field("summary", e.target.value)} rows={4} maxLength={2000} className={textarea} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">代码仓库链接</span>
              <input value={form.repo_url} onChange={(e) => field("repo_url", e.target.value)} maxLength={500} className={input} placeholder="https://..." inputMode="url" />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">Demo 链接</span>
              <input value={form.demo_url} onChange={(e) => field("demo_url", e.target.value)} maxLength={500} className={input} placeholder="https://..." inputMode="url" />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">封面图链接</span>
              <input value={form.cover_image} onChange={(e) => field("cover_image", e.target.value)} maxLength={500} className={input} placeholder="https://..." inputMode="url" />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-semibold text-ink">标签<span className="ml-1 text-[11.5px] font-normal text-faint">逗号或空格分隔</span></span>
              <input value={form.tags} onChange={(e) => field("tags", e.target.value)} maxLength={200} className={input} placeholder="ai, nextjs" />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy === "save"}
              className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60"
            >
              {busy === "save" ? "保存中…" : "保存修改"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setNotice(null);
              }}
              className="h-[38px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink"
            >
              取消
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

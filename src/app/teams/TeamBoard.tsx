"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { TeamPostView, PickerEvent } from "@/lib/community";
import { Comments } from "@/components/Comments";
import { ReportButton } from "@/components/ReportButton";

export interface TeamBoardUser {
  id: number;
  display_name: string;
  handle: string;
  isAdmin?: boolean;
}

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

const MAX = {
  author_name: 40,
  contact: 120,
  role: 60,
  skills: 160,
  looking_for: 200,
  message: 1000,
} as const;

type FormKey = keyof typeof MAX;
type FormState = Record<FormKey, string>;

const EMPTY: FormState = { author_name: "", contact: "", role: "", skills: "", looking_for: "", message: "" };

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

export function TeamBoard({
  eventId,
  eventSlug,
  events,
  initialPosts,
  showEventLink = true,
  heading,
  currentUser = null,
}: {
  eventId?: number;
  eventSlug?: string;
  events?: PickerEvent[];
  initialPosts: TeamPostView[];
  /** Show the linked event title on each card (false on the event's own board). */
  showEventLink?: boolean;
  heading?: string;
  /** Signed-in account (null / omitted → anonymous posting as before). */
  currentUser?: TeamBoardUser | null;
}) {
  const [posts, setPosts] = useState<TeamPostView[]>(initialPosts);
  const [form, setForm] = useState<FormState>(() =>
    currentUser ? { ...EMPTY, author_name: currentUser.display_name } : EMPTY,
  );
  const [selectedEvent, setSelectedEvent] = useState<string>(eventId ? String(eventId) : "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [cardBusy, setCardBusy] = useState<number | null>(null);
  const [cardNotice, setCardNotice] = useState<{ id: number; ok: boolean; message: string } | null>(null);
  const [openComments, setOpenComments] = useState<Set<number>>(() => new Set());

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    // Keep the prefilled author name in sync when the session resolves after mount.
    if (currentUser) setForm((f) => (f.author_name ? f : { ...f, author_name: currentUser.display_name }));
  }, [currentUser]);

  function toggleComments(id: number) {
    setOpenComments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function canManage(p: TeamPostView): boolean {
    if (!currentUser) return false;
    if (currentUser.isAdmin) return true;
    return p.user_id !== null && p.user_id === currentUser.id;
  }

  async function updatePostStatus(p: TeamPostView, status: "open" | "closed") {
    if (cardBusy !== null) return;
    setCardBusy(p.id);
    setCardNotice(null);
    try {
      const res = await fetch(`/api/teams/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { ok?: boolean; item?: TeamPostView; error?: string };
      if (res.ok && data.ok && data.item) {
        setPosts((list) => list.map((x) => (x.id === p.id ? data.item! : x)));
        setCardNotice({ id: p.id, ok: true, message: status === "closed" ? "已关闭组队帖，不再展示给其他人。" : "已重新开放组队帖。" });
      } else {
        setCardNotice({ id: p.id, ok: false, message: data.error ?? "操作失败，请稍后重试" });
      }
    } catch {
      setCardNotice({ id: p.id, ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setCardBusy(null);
    }
  }

  async function deletePost(p: TeamPostView) {
    if (cardBusy !== null) return;
    if (!window.confirm("确定删除这条组队帖吗？此操作不可恢复。")) return;
    setCardBusy(p.id);
    setCardNotice(null);
    try {
      const res = await fetch(`/api/teams/${p.id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setPosts((list) => list.filter((x) => x.id !== p.id));
      } else {
        setCardNotice({ id: p.id, ok: false, message: data.error ?? "删除失败，请稍后重试" });
      }
    } catch {
      setCardNotice({ id: p.id, ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setCardBusy(null);
    }
  }

  const eventById = useMemo(() => {
    const m = new Map<number, PickerEvent>();
    for (const e of events ?? []) m.set(e.id, e);
    return m;
  }, [events]);

  const canPost = Boolean(eventId) || (events && events.length > 0);

  function field(key: FormKey, value: string) {
    setForm((f) => ({ ...f, [key]: value.slice(0, MAX[key]) }));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    const authorName = currentUser ? currentUser.display_name : form.author_name.trim();
    const targetEventId = eventId ?? Number(selectedEvent);
    const lookingFor = form.looking_for.trim();
    const message = form.message.trim();

    if (!Number.isInteger(targetEventId) || targetEventId <= 0) {
      setNotice({ ok: false, message: "请先选择要参加 / 正在参加的赛事" });
      return;
    }
    if (!currentUser && authorName.length < 2) {
      setNotice({ ok: false, message: "请填写昵称（至少 2 个字）" });
      return;
    }
    if (!lookingFor && !message) {
      setNotice({ ok: false, message: "请填写「想找的队友」或「补充说明」至少一项" });
      return;
    }
    const contact = form.contact.trim();
    if (contact && /[<>]/.test(contact)) {
      setNotice({ ok: false, message: "联系方式请填写纯文本（不要包含 < > 符号）" });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: targetEventId,
          author_name: authorName,
          contact: contact || undefined,
          role: form.role.trim() || undefined,
          skills: form.skills.trim() || undefined,
          looking_for: lookingFor || undefined,
          message: message || undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: number; item?: TeamPostView; error?: string };
      if (res.ok && data.ok && data.id) {
        if (data.item) {
          setPosts((list) => [data.item!, ...list]);
        }
        setForm((f) => ({ ...EMPTY, author_name: currentUser ? currentUser.display_name : f.author_name }));
        setNotice({ ok: true, message: "组队帖已发布，其他参赛者现在可以看到它了。" });
        setOpen(false);
      } else {
        setNotice({ ok: false, message: data.error ?? `发布失败（${res.status}），请稍后重试` });
      }
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* Post list */}
      <section className="min-w-0 order-2 lg:order-1" aria-label="组队帖列表">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.02em]">{heading ?? "正在找队友"}</h2>
          <span className="font-mono text-[11.5px] text-faint">{posts.filter((p) => p.status === "open").length} 条开放中</span>
        </div>

        {posts.length === 0 ? (
          <div className="mt-4 rounded-card border border-dashed border-line-strong bg-surface/60 p-6 text-center">
            <p className="text-[14px] font-semibold text-ink">还没有人发组队帖</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-muted">
              写下你会什么、想找什么样的队友，第一条组队帖由你来发。
            </p>
            {canPost ? (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="mt-4 rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
              >
                发布组队帖
              </button>
            ) : (
              <Link href="/teams" className="mt-4 inline-block rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">
                去 /teams 选择赛事找队友
              </Link>
            )}
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {posts.map((p) => {
              const manage = canManage(p);
              const hidden = p.status === "hidden";
              return (
              <li key={p.id} className={`rounded-card border border-line p-4 ${hidden ? "bg-paper" : "bg-surface"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-soft font-mono text-[12px] font-bold text-ink" aria-hidden>
                    {(p.author_display_name || p.author_name).slice(0, 1).toUpperCase()}
                  </span>
                  {p.user_id && p.author_handle ? (
                    <Link
                      href={`/u/${p.author_handle}`}
                      className="flex min-w-0 items-center gap-1.5 text-[14px] font-bold text-ink hover:text-accent hover:underline"
                      title={p.author_display_name ? `${p.author_display_name} · @${p.author_handle}` : `@${p.author_handle}`}
                    >
                      <span className="min-w-0 truncate">{p.author_display_name || p.author_name}</span>
                      <span className="shrink-0 font-mono text-[11px] font-normal text-faint">@{p.author_handle}</span>
                    </Link>
                  ) : (
                    <span className="min-w-0 truncate text-[14px] font-bold text-ink">{p.author_name}</span>
                  )}
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      p.status === "open"
                        ? "bg-green-soft text-green"
                        : p.status === "hidden"
                          ? "border border-accent/30 bg-accent-soft text-accent"
                          : "bg-ink-soft text-muted"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${p.status === "open" ? "bg-green" : p.status === "hidden" ? "bg-accent" : "bg-faint"}`}
                      aria-hidden
                    />
                    {p.status === "open" ? "找队友中" : p.status === "hidden" ? "已隐藏" : "已关闭"}
                  </span>
                  <time
                    dateTime={p.created_at}
                    title={absoluteTime(p.created_at)}
                    className="ml-auto shrink-0 font-mono text-[11px] text-faint"
                    suppressHydrationWarning
                  >
                    {mounted ? relativeTime(p.created_at) : absoluteTime(p.created_at)}
                  </time>
                </div>

                {hidden ? (
                  <p className="mt-2 text-[12.5px] text-muted">这条组队帖已被管理员隐藏，仅你和管理员可见。</p>
                ) : null}

                {showEventLink && p.event_slug ? (
                  <Link
                    href={eventSlug && p.event_slug === eventSlug ? `/events/${p.event_slug}` : `/events/${p.event_slug}/team`}
                    className="mt-2 inline-flex max-w-full items-center gap-1 rounded-md bg-accent-soft px-2 py-0.5 text-[12px] font-semibold text-accent hover:underline"
                  >
                    <span className="truncate">{p.event_title}</span>
                    <span aria-hidden>→</span>
                  </Link>
                ) : null}

                <dl className="mt-3 space-y-1.5 text-[13px] leading-relaxed">
                  {p.role ? (
                    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                      <dt className="text-faint">我能提供</dt>
                      <dd className="min-w-0 break-words text-ink">{p.role}</dd>
                    </div>
                  ) : null}
                  {p.skills ? (
                    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                      <dt className="text-faint">技能</dt>
                      <dd className="min-w-0 break-words text-ink">{p.skills}</dd>
                    </div>
                  ) : null}
                  {p.looking_for ? (
                    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                      <dt className="text-faint">想找</dt>
                      <dd className="min-w-0 break-words font-medium text-ink">{p.looking_for}</dd>
                    </div>
                  ) : null}
                  {p.message ? (
                    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                      <dt className="text-faint">说明</dt>
                      <dd className="min-w-0 whitespace-pre-line break-words text-muted">{p.message}</dd>
                    </div>
                  ) : null}
                </dl>

                {p.contact ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-paper px-3 py-2 text-[13px]">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint">联系</span>
                    <span className="min-w-0 break-all font-medium text-ink">{p.contact}</span>
                  </div>
                ) : (
                  <p className="mt-3 text-[12px] text-faint">发布者未留下联系方式，请在赛事社群或线下寻找 TA。</p>
                )}

                {cardNotice && cardNotice.id === p.id ? (
                  <p
                    role={cardNotice.ok ? "status" : "alert"}
                    className={`mt-3 rounded-xl px-3 py-1.5 text-[12.5px] font-medium ${
                      cardNotice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"
                    }`}
                  >
                    {cardNotice.message}
                  </p>
                ) : null}

                {/* Card actions: manage (owner / admin) + report + comments toggle */}
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-3">
                  {manage ? (
                    <>
                      {p.status !== "hidden" ? (
                        <button
                          type="button"
                          onClick={() => void updatePostStatus(p, p.status === "open" ? "closed" : "open")}
                          disabled={cardBusy === p.id}
                          className="font-mono text-[11px] font-semibold text-muted hover:text-ink hover:underline disabled:opacity-60"
                        >
                          {p.status === "open" ? "关闭组队帖" : "重新开放"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void deletePost(p)}
                        disabled={cardBusy === p.id}
                        className="font-mono text-[11px] text-faint hover:text-accent hover:underline disabled:opacity-60"
                      >
                        删除
                      </button>
                      <Link href="/account" className="font-mono text-[11px] text-faint hover:text-ink hover:underline">
                        我的组队帖
                      </Link>
                    </>
                  ) : (
                    <ReportButton targetType="team_post" targetId={p.id} />
                  )}
                  <button
                    type="button"
                    onClick={() => toggleComments(p.id)}
                    aria-expanded={openComments.has(p.id)}
                    className="ml-auto font-mono text-[11px] font-semibold text-muted hover:text-accent hover:underline"
                  >
                    {openComments.has(p.id) ? "收起评论" : "评论"}
                  </button>
                </div>

                {openComments.has(p.id) ? (
                  <Comments
                    targetType="team_post"
                    targetId={p.id}
                    signedInName={currentUser ? currentUser.display_name : null}
                    currentUserId={currentUser ? currentUser.id : null}
                    isAdmin={Boolean(currentUser?.isAdmin)}
                  />
                ) : null}
              </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Post form */}
      <aside className="order-1 lg:order-2">
        <div className="lg:sticky lg:top-20">
          <div className="rounded-card border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-bold tracking-[-0.02em]">发布组队帖</h2>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  {currentUser ? `以 @${currentUser.handle} 身份发布，可在「我的组队帖」中管理。` : "免费、可匿名发布。帖子会在赛事结束后自动过期。"}
                </p>
              </div>
              {canPost ? (
                <button
                  type="button"
                  onClick={() => setOpen((o) => !o)}
                  aria-expanded={open}
                  className="shrink-0 rounded-xl border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold hover:border-ink lg:hidden"
                >
                  {open ? "收起" : "去发布"}
                </button>
              ) : null}
            </div>

            {!canPost ? (
              <p className="mt-3 rounded-xl bg-ink-soft px-3 py-2 text-[13px] text-muted">
                当前没有可报名的赛事。先去 <Link href="/" className="font-semibold text-ink underline">发现页面</Link> 找一场感兴趣的黑客松，再回来发组队帖。
              </p>
            ) : (
              <div className={`${open ? "block" : "hidden"} mt-4 lg:block`}>
                {notice ? (
                  <p
                    role={notice.ok ? "status" : "alert"}
                    className={`mb-3 rounded-xl px-3 py-2 text-[13px] font-medium ${
                      notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"
                    }`}
                  >
                    {notice.message}
                  </p>
                ) : null}

                <form onSubmit={onSubmit} className="space-y-3" noValidate>
                  {!eventId && events ? (
                    <Field label="参加哪个赛事" required hint="必选">
                      <select
                        name="event_id"
                        value={selectedEvent}
                        onChange={(e) => setSelectedEvent(e.target.value)}
                        className={input}
                        aria-label="选择赛事"
                      >
                        <option value="">选择一场赛事…</option>
                        {events.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.title}
                            {ev.start_date ? ` · ${ev.start_date}` : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}

                  {currentUser ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-[13px]">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink-soft font-mono text-[11px] font-bold text-ink" aria-hidden>
                        {currentUser.display_name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 truncate font-semibold text-ink">{currentUser.display_name}</span>
                      <Link href={`/u/${currentUser.handle}`} className="shrink-0 font-mono text-[11.5px] text-accent hover:underline">
                        @{currentUser.handle}
                      </Link>
                      <span className="ml-auto shrink-0 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">已登录</span>
                    </div>
                  ) : (
                    <>
                      <Field label="昵称" required hint="2–40 字，公开展示">
                        <input
                          name="author_name"
                          value={form.author_name}
                          onChange={(e) => field("author_name", e.target.value)}
                          required
                          minLength={2}
                          maxLength={MAX.author_name}
                          className={input}
                          placeholder="例如：小林 / Lin"
                          autoComplete="nickname"
                        />
                      </Field>
                      <p className="text-[11.5px] leading-relaxed text-faint">
                        已有账号？{" "}
                        <Link href="/login" className="font-semibold text-accent hover:underline">
                          登录
                        </Link>{" "}
                        后发布可关联到你的主页，并在「我的组队帖」里随时关闭或删除。
                      </p>
                    </>
                  )}

                  <Field label="联系方式" hint="可选 · 公开可见，最多 120 字">
                    <input
                      name="contact"
                      value={form.contact}
                      onChange={(e) => field("contact", e.target.value)}
                      maxLength={MAX.contact}
                      className={input}
                      placeholder="微信 / 邮箱 / X / Discord（纯文本）"
                    />
                  </Field>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    <Field label="我能提供 / 我的角色" hint="可选">
                      <input
                        name="role"
                        value={form.role}
                        onChange={(e) => field("role", e.target.value)}
                        maxLength={MAX.role}
                        className={input}
                        placeholder="前端 / 后端 / 设计 / PM / 算法"
                      />
                    </Field>
                    <Field label="技能与经验" hint="可选">
                      <input
                        name="skills"
                        value={form.skills}
                        onChange={(e) => field("skills", e.target.value)}
                        maxLength={MAX.skills}
                        className={input}
                        placeholder="Next.js、LLM 应用、做过 2 次黑客松"
                      />
                    </Field>
                  </div>

                  <Field label="想找的队友" hint="与下方说明至少填一项">
                    <input
                      name="looking_for"
                      value={form.looking_for}
                      onChange={(e) => field("looking_for", e.target.value)}
                      maxLength={MAX.looking_for}
                      className={input}
                      placeholder="例如：后端 1 人 + 设计师 1 人，会 RAG 更佳"
                    />
                  </Field>

                  <Field label="补充说明" hint="可选">
                    <textarea
                      name="message"
                      value={form.message}
                      onChange={(e) => field("message", e.target.value)}
                      rows={3}
                      maxLength={MAX.message}
                      className={textarea}
                      placeholder="想做什么方向？需要几天？有没有现成的想法？"
                    />
                  </Field>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busy ? "发布中…" : "发布组队帖"}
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
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-faint">
                    同一赛事同一昵称每小时限发 1 条，每个赛事最多保留 20 条开放帖。请勿填写手机号、身份证等敏感信息，联系方式会公开展示。
                  </p>
                </form>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

/** Client-side search-select used on /teams to jump to an event's team board. */
export function EventPicker({
  events,
  teamsWithPosts,
  placeholder = "搜索赛事名称，跳转到该赛事的组队页…",
}: {
  events: PickerEvent[];
  /** Event ids that already have open team posts (shown first, with a count). */
  teamsWithPosts: { id: number; count: number }[];
  placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const counts = useMemo(() => {
    const m = new Map<number, number>();
    for (const t of teamsWithPosts) m.set(t.id, t.count);
    return m;
  }, [teamsWithPosts]);

  const sorted = useMemo(() => {
    return [...events]
      .map((ev) => ({ ev, count: counts.get(ev.id) ?? 0 }))
      .sort((a, b) => b.count - a.count);
  }, [events, counts]);

  const list = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return sorted.filter((x) => x.count > 0).slice(0, 8);
    return sorted.filter((x) => x.ev.title.toLowerCase().includes(kw) || x.ev.slug.toLowerCase().includes(kw)).slice(0, 12);
  }, [q, sorted]);

  const qs = q.trim();
  const exact = qs ? sorted.find((x) => x.ev.title.toLowerCase().includes(qs.toLowerCase())) : null;
  const directHref = exact ? `/events/${exact.ev.slug}/team` : list[0] ? `/events/${list[0].ev.slug}/team` : null;

  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <label className="block">
        <span className="mb-1 flex items-baseline justify-between gap-2">
          <span className="text-[12.5px] font-semibold text-ink">找某场赛事的组队页</span>
          <span className="text-[11.5px] text-faint">共 {events.length} 场可报名的赛事</span>
        </span>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder}
            aria-label="搜索赛事"
            className={input}
          />
          {directHref ? (
            <Link
              href={directHref}
              className="inline-flex h-[40px] shrink-0 items-center justify-center rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
            >
              打开组队页
            </Link>
          ) : null}
        </div>
      </label>
      <ul className="mt-2 divide-y divide-line/70">
        {list.length === 0 ? (
          <li className="py-2 text-[12.5px] text-faint">
            {qs ? "没有匹配的赛事，试试更短的关键词。" : "暂时没有赛事有开放中的组队帖——用上面的搜索或在下方直接发布第一条。"}
          </li>
        ) : (
          list.map(({ ev, count }) => (
            <li key={ev.id} className="flex items-center justify-between gap-3 py-2">
              <Link href={`/events/${ev.slug}/team`} className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink hover:text-accent hover:underline">
                {ev.title}
              </Link>
              <span className="flex shrink-0 items-center gap-2">
                {ev.start_date ? <span className="hidden font-mono text-[11px] text-faint sm:inline">{ev.start_date}</span> : null}
                {count > 0 ? (
                  <span className="rounded-full bg-green-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-green">
                    {count} 条组队帖
                  </span>
                ) : null}
                <Link href={`/events/${ev.slug}/team`} className="font-mono text-[11px] font-semibold text-accent hover:underline">
                  去组队 →
                </Link>
              </span>
            </li>
          ))
        )}
      </ul>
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

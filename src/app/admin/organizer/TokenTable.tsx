"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface TokenRowView {
  id: number;
  eventId: number;
  eventTitle: string;
  eventSlug: string;
  organizerName: string;
  contactEmail: string | null;
  tokenPrefix: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  active: boolean;
}

export function TokenTable({ initial }: { initial: TokenRowView[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [minted, setMinted] = useState<{ path: string; token: string; eventTitle: string } | null>(null);
  const [eventIdInput, setEventIdInput] = useState("");
  const [orgName, setOrgName] = useState("");
  const [email, setEmail] = useState("");

  async function post(body: Record<string, unknown>, after?: (data: Record<string, unknown>) => void) {
    setBusy(typeof body.id === "number" ? (body.id as number) : -1);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/organizer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok || !data.ok) setMsg(String(data.error ?? "操作失败"));
      else {
        if (after) after(data);
        startTransition(() => router.refresh());
      }
    } catch {
      setMsg("网络异常");
    } finally {
      setBusy(null);
    }
  }

  async function mint() {
    const eid = Number(eventIdInput);
    if (!Number.isInteger(eid) || eid <= 0) { setMsg("请填写有效的赛事编号（可在赛事详情页 URL 或 API 中看到）"); return; }
    if (orgName.trim().length < 2) { setMsg("请填写主办方名称"); return; }
    await post({ action: "mint", event_id: eid, organizer_name: orgName.trim(), contact_email: email.trim() || undefined }, (data) => {
      setMinted({ path: String(data.path), token: String(data.token), eventTitle: `赛事 #${eid}` });
      setEventIdInput("");
      setOrgName("");
      setEmail("");
    });
  }

  return (
    <div className="mt-6">
      {msg ? <p role="alert" className="mb-3 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{msg}</p> : null}

      {minted ? (
        <div className="mb-5 rounded-card border-2 border-green/40 bg-green-soft/40 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[14px] font-bold">已重新签发 {minted.eventTitle} 的编辑链接</div>
            <button type="button" onClick={() => setMinted(null)} className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-muted hover:text-ink">关闭</button>
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">只显示这一次，请立即复制并发送给主办方：</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-ink px-3 py-2 font-mono text-[12px] text-white">{typeof window !== "undefined" ? window.location.origin : ""}{minted.path}</code>
            <button type="button" onClick={() => { if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(`${window.location.origin}${minted.path}`).catch(() => {}); }} className="h-[36px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent">复制链接</button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-line bg-paper/70 text-[12px] text-faint">
              <th className="px-3 py-2.5 font-medium">赛事</th>
              <th className="px-3 py-2.5 font-medium">主办方 / 联系方式</th>
              <th className="px-3 py-2.5 font-medium">令牌前缀</th>
              <th className="px-3 py-2.5 font-medium">签发 / 到期</th>
              <th className="px-3 py-2.5 font-medium">最近使用</th>
              <th className="px-3 py-2.5 font-medium">状态</th>
              <th className="px-3 py-2.5 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {initial.map((t) => (
              <tr key={t.id} className="border-b border-line/70 align-top last:border-b-0">
                <td className="max-w-[260px] px-3 py-2.5">
                  <Link href={`/events/${t.eventSlug}`} className="line-clamp-2 font-semibold hover:text-accent">{t.eventTitle}</Link>
                  <div className="mt-0.5 font-mono text-[11px] text-faint">event #{t.eventId}</div>
                </td>
                <td className="max-w-[200px] px-3 py-2.5">
                  <div className="truncate font-medium">{t.organizerName}</div>
                  {t.contactEmail ? <div className="truncate font-mono text-[11.5px] text-muted">{t.contactEmail}</div> : null}
                </td>
                <td className="px-3 py-2.5 font-mono text-[12px] text-muted">{t.tokenPrefix}…</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11.5px] text-muted">
                  <div>{t.createdAt}</div>
                  <div className="text-faint">→ {t.expiresAt}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11.5px] text-muted">{t.lastUsedAt ?? "—"}</td>
                <td className="px-3 py-2.5">
                  {t.revokedAt ? (
                    <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11.5px] font-medium text-muted">已吊销 · {t.revokedAt}</span>
                  ) : t.active ? (
                    <span className="rounded bg-green-soft px-1.5 py-0.5 text-[11.5px] font-semibold text-green">有效</span>
                  ) : (
                    <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[11.5px] font-medium text-amber">已过期</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {t.active ? (
                    <button type="button" onClick={() => post({ action: "revoke", id: t.id })} disabled={busy !== null} className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold hover:border-accent hover:text-accent disabled:opacity-60">
                      {busy === t.id ? "处理中…" : "吊销"}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 rounded-card border border-line bg-surface p-4">
        <h2 className="text-[14px] font-bold">重新签发编辑链接</h2>
        <p className="mt-1 text-[12.5px] text-muted">主办方弄丢了链接时用。只在确认对方身份后签发；签发后请立即把链接发给对方（只显示一次）。</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <input value={eventIdInput} onChange={(e) => setEventIdInput(e.target.value.replace(/[^0-9]/g, ""))} placeholder="赛事编号 event id" inputMode="numeric" className="h-[40px] rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" />
          <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="主办方名称（至少 2 字）" className="h-[40px] rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="联系邮箱（可选）" className="h-[40px] rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none placeholder:text-faint focus:border-ink focus:bg-surface" />
          <button type="button" onClick={() => void mint()} disabled={busy !== null} className="h-[40px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-60">{busy === -1 ? "签发中…" : "签发"}</button>
        </div>
      </div>
    </div>
  );
}

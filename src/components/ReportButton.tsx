"use client";

import { useState } from "react";
import { REPORT_REASONS } from "@/lib/reportReasons";

/**
 * Small unobtrusive 「举报」 control that expands an inline native `<details>` panel with a
 * reason select + optional detail and POSTs to `/api/reports`. Fits inside cards and lists.
 */
export function ReportButton({
  targetType,
  targetId,
  className,
}: {
  targetType: "team_post" | "project" | "comment";
  targetId: number;
  className?: string;
}) {
  const [reason, setReason] = useState<string>(REPORT_REASONS[0].key);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: targetType, target_id: targetId, reason, detail: detail.trim() || undefined }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; message?: string };
      if (res.ok && data.ok) {
        setDone(data.message ?? "已收到举报，感谢你的反馈。");
        setDetail("");
      } else {
        setError(data.error ?? `举报失败（${res.status}），请稍后重试`);
      }
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <span className={`font-mono text-[11px] text-faint ${className ?? ""}`} role="status">
        {done}
      </span>
    );
  }

  return (
    <details className={`group text-[11px] ${className ?? ""}`}>
      <summary className="cursor-pointer select-none list-none font-mono text-[11px] text-faint hover:text-accent [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">举报</span>
        <span className="hidden group-open:inline">收起举报</span>
      </summary>
      <form onSubmit={submit} className="mt-2 space-y-2 rounded-xl border border-line bg-surface p-2.5" noValidate>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-label="举报原因"
          className="h-[34px] w-full rounded-lg border border-line bg-paper/60 px-2 text-[12.5px] outline-none focus:border-ink focus:bg-surface"
        >
          {REPORT_REASONS.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value.slice(0, 500))}
          rows={2}
          maxLength={500}
          placeholder="补充说明（可选）"
          aria-label="举报补充说明"
          className="w-full rounded-lg border border-line bg-paper/60 px-2 py-1.5 text-[12.5px] leading-relaxed outline-none placeholder:text-faint focus:border-ink focus:bg-surface"
        />
        {error ? (
          <p role="alert" className="text-[11.5px] font-medium text-accent">
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={busy}
            className="h-[30px] rounded-lg bg-ink px-3 text-[12px] font-semibold text-white transition-colors hover:bg-accent disabled:opacity-60"
          >
            {busy ? "提交中…" : "提交举报"}
          </button>
          <span className="text-[11px] text-faint">管理员会尽快处理</span>
        </div>
      </form>
    </details>
  );
}

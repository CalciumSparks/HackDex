"use client";

import { useState } from "react";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";
const textarea =
  "w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

const CORRECTION_FIELDS: { value: string; label: string }[] = [
  { value: "title", label: "赛事名称" },
  { value: "start_date", label: "开始日期" },
  { value: "end_date", label: "结束日期" },
  { value: "reg_deadline", label: "报名截止时间" },
  { value: "mode", label: "参与形式" },
  { value: "city", label: "城市" },
  { value: "prize_raw", label: "奖金 / 奖品" },
  { value: "organizer", label: "主办方" },
  { value: "official_url", label: "官方链接" },
  { value: "eligibility_raw", label: "参赛资格" },
  { value: "fee", label: "报名费用" },
];

type Panel = "claim" | "correction";
type Notice = { ok: boolean; message: string };

export function ClaimButtons({ eventId, slug }: { eventId: number; slug: string }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState<Panel | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [field, setField] = useState("reg_deadline");

  function toggle(next: Panel) {
    setNotice(null);
    setPanel((p) => (p === next ? null : next));
  }

  async function submit(url: string, body: Record<string, unknown>, which: Panel): Promise<boolean> {
    setBusy(which);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (res.ok && data.ok) {
        setNotice({ ok: true, message: data.message ?? "已提交，我们会核对官方页面后处理" });
        return true;
      }
      setNotice({ ok: false, message: data.error ?? "提交失败，请稍后重试" });
      return false;
    } catch {
      setNotice({ ok: false, message: "网络异常，请稍后重试" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>, which: Panel) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const body: Record<string, string | number> = {};
    fd.forEach((v, k) => {
      body[k] = String(v).trim();
    });
    body.event_id = eventId;
    const ok = await submit(which === "claim" ? "/api/claims" : "/api/corrections", body, which);
    if (ok) form.reset();
  }

  const btn = (active: boolean) =>
    `inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
      active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"
    }`;

  return (
    <div className="rounded-card border border-line bg-surface p-4" data-event-slug={slug}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => toggle("claim")} aria-expanded={panel === "claim"} className={btn(panel === "claim")}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3 4 7v6c0 4.4 3.4 7.3 8 8 4.6-.7 8-3.6 8-8V7l-8-4Z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          我是主办方 · 认领 / 更正
        </button>
        <button type="button" onClick={() => toggle("correction")} aria-expanded={panel === "correction"} className={btn(panel === "correction")}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
            <path d="m13.5 6.5 4 4" />
          </svg>
          纠错
        </button>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-faint">主办方认领或发现信息有误？提交后我们会对照官方页面人工核对，再更新条目。</p>

      {notice ? (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`mt-3 rounded-xl px-3 py-2 text-[13px] font-medium ${notice.ok ? "bg-green-soft text-green" : "border border-accent/30 bg-accent-soft text-accent"}`}
        >
          {notice.message}
        </p>
      ) : null}

      {panel === "claim" ? (
        <form onSubmit={(e) => onSubmit(e, "claim")} className="mt-4 space-y-3 border-t border-line pt-4" noValidate>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">主办方认领 / 自助更正</div>
          <Field label="主办方名称" required>
            <input name="organizer_name" required minLength={2} maxLength={160} className={input} placeholder="你代表的主办方 / 团队全称" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="联系邮箱" hint="便于核对身份">
              <input name="contact_email" type="email" maxLength={254} className={input} placeholder="you@example.com" inputMode="email" />
            </Field>
            <Field label="你的角色" hint="可选">
              <input name="role" maxLength={80} className={input} placeholder="主办方 / 志愿者 / 合作方" />
            </Field>
          </div>
          <Field label="证明材料链接" hint="官网、官方公告或可证明身份的页面">
            <input name="evidence_url" type="url" maxLength={500} className={input} placeholder="https://..." inputMode="url" />
          </Field>
          <Field label="留言" hint="可选，需要更正哪些字段">
            <textarea name="message" rows={3} maxLength={2000} className={textarea} placeholder="例如：报名截止时间已延期至 1 月 5 日，官网已更新。" />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy === "claim"} className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60">
              {busy === "claim" ? "提交中…" : "提交认领申请"}
            </button>
            <button type="button" onClick={() => setPanel(null)} className="h-[38px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink">
              收起
            </button>
            <span className="text-[11.5px] text-faint">我们不会公开你的联系方式。</span>
          </div>
        </form>
      ) : null}

      {panel === "correction" ? (
        <form onSubmit={(e) => onSubmit(e, "correction")} className="mt-4 space-y-3 border-t border-line pt-4" noValidate>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">纠错 · 告诉我们哪里不对</div>
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <Field label="需要更正的字段" required>
              <select name="field" value={field} onChange={(e) => setField(e.target.value)} className={input}>
                {CORRECTION_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="建议的正确内容" required hint="最多 500 字">
              <input
                name="suggested_value"
                required
                maxLength={500}
                className={input}
                placeholder={
                  field === "reg_deadline" || field === "start_date" || field === "end_date"
                    ? "例如 2027-01-05"
                    : field === "official_url"
                      ? "https://..."
                      : field === "mode"
                        ? "online / offline / hybrid"
                        : "填写正确的内容"
                }
              />
            </Field>
          </div>
          <Field label="说明 / 依据" hint="可选，附上官方链接更有帮助">
            <textarea name="note" rows={2} maxLength={1000} className={textarea} placeholder="例如：官网公告写明截止时间延期一周。" />
          </Field>
          <Field label="联系方式" hint="可选，仅用于核对">
            <input name="contact" maxLength={200} className={input} placeholder="邮箱 / 微信 / X 用户名" />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy === "correction"} className="h-[38px] rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60">
              {busy === "correction" ? "提交中…" : "提交纠错"}
            </button>
            <button type="button" onClick={() => setPanel(null)} className="h-[38px] rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-ink">
              收起
            </button>
          </div>
        </form>
      ) : null}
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

"use client";

import { useState } from "react";

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

export function SubmitForm() {
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; id?: number } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const body: Record<string, string> = {};
    fd.forEach((v, k) => {
      body[k] = String(v);
    });
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { ok: boolean; message?: string; error?: string; id?: number; duplicate?: boolean };
      if (res.ok && data.ok) {
        setResult({ ok: true, message: data.message ?? "已提交", id: data.id });
        if (!data.duplicate) form.reset();
      } else {
        setResult({ ok: false, message: data.error ?? "提交失败，请稍后重试" });
      }
    } catch {
      setResult({ ok: false, message: "网络异常，请稍后重试" });
    } finally {
      setSubmitting(false);
    }
  }

  if (result?.ok) {
    return (
      <div className="py-6 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-green-soft text-green">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 12.5l4.5 4.5L19 7" />
          </svg>
        </div>
        <h2 className="mt-4 text-[19px] font-bold">已收到你的提交</h2>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-muted">{result.message}</p>
        {result.id ? <p className="mt-2 font-mono text-[12px] text-faint">提交编号 #{result.id}</p> : null}
        <button type="button" onClick={() => setResult(null)} className="mt-5 rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">
          再提交一条
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="赛事名称" required hint="与官方页面一致的完整名称">
        <input name="title" required minLength={3} maxLength={180} className={input} placeholder="例如：2027 上海 AI Agent 黑客松" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="官方链接" required={false} hint="赛事官网、公告页或主办方页面">
          <input name="official_url" type="url" className={input} placeholder="https://..." inputMode="url" />
        </Field>
        <Field label="报名链接" required={false} hint="报名表 / 活动平台页面（可与官方链接相同）">
          <input name="apply_url" type="url" className={input} placeholder="https://..." inputMode="url" />
        </Field>
      </div>
      <p className="-mt-2 text-[12px] text-faint">两个链接至少填一个；填了报名链接会同时作为官方来源。</p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="主办方">
          <input name="organizer" maxLength={120} className={input} placeholder="学校、社区或公司名称" />
        </Field>
        <Field label="参与形式">
          <select name="mode" className={input} defaultValue="offline">
            <option value="offline">线下</option>
            <option value="online">线上</option>
            <option value="hybrid">线上 + 线下</option>
            <option value="unknown">不确定</option>
          </select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="开始日期">
          <input name="start_date" type="date" className={input} />
        </Field>
        <Field label="结束日期">
          <input name="end_date" type="date" className={input} />
        </Field>
        <Field label="报名截止日期">
          <input name="reg_deadline" type="date" className={input} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="城市" hint="线下 / 混合赛事填写">
          <input name="city" maxLength={80} className={input} placeholder="例如：上海、深圳、线上" />
        </Field>
        <Field label="奖金 / 奖品" hint="原文即可，例如「总奖池 10 万元」">
          <input name="prize_raw" maxLength={200} className={input} placeholder="总奖池 ¥100,000" />
        </Field>
      </div>

      <Field label="报名费用" hint="填「免费」或具体金额，例如「免费」「¥50/人」「S$68」">
        <input name="fee_raw" maxLength={80} className={input} placeholder="免费 / ¥50 / S$68 每人" />
      </Field>

      <Field label="简介" hint="一两句话说明主题、赛道或亮点；如有公开信息请尽量与官方页面一致">
        <textarea name="description" rows={4} maxLength={3000} className="w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface" placeholder="面向谁、做什么方向、有什么要求……" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="你的称呼" hint="可选">
          <input name="submitter" maxLength={120} className={input} placeholder="怎么称呼你" />
        </Field>
        <Field label="联系方式" hint="可选，仅用于审核时向你确认信息">
          <input name="contact" maxLength={200} className={input} placeholder="微信号 / X 用户名" />
        </Field>
      </div>

      <Field label="邮箱（可选，截止前提醒）" hint="仅用于报名截止前的一封提醒，不会公开">
        <input name="email" type="email" maxLength={254} className={input} placeholder="you@example.com" inputMode="email" autoComplete="email" />
      </Field>

      {result && !result.ok ? (
        <p role="alert" className="rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent">{result.message}</p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="max-w-sm text-[12px] leading-relaxed text-faint">提交即表示你确认所填信息来自公开可核实的来源。我们不会公开你的联系方式。</p>
        <button type="submit" disabled={submitting} className="h-[42px] rounded-xl bg-ink px-5 text-[14px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60">
          {submitting ? "提交中…" : "提交审核"}
        </button>
      </div>
    </form>
  );
}

function Field({ label, required = false, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink">
          {label}
          {required ? <span className="ml-0.5 text-accent">*</span> : null}
        </span>
        {hint ? <span className="truncate text-[11.5px] font-normal text-faint">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

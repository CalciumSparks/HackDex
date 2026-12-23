"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export interface OrganizerEditorProps {
  token: string;
  event: { id: number; slug: string; title: string; startDate: string | null; endDate: string | null };
  values: Record<string, string>;
  fields: { key: string; label: string; hint: string }[];
  organizer: { name: string; email: string | null; expiresAt: string };
  lastVerifiedAt: string | null;
}

const input =
  "h-[40px] w-full rounded-xl border border-line bg-paper/60 px-3 text-[14px] outline-none transition-colors placeholder:text-faint focus:border-ink focus:bg-surface";

const MODE_OPTIONS: { value: string; label: string }[] = [
  { value: "offline", label: "线下" },
  { value: "online", label: "线上" },
  { value: "hybrid", label: "线上 + 线下" },
  { value: "unknown", label: "未说明" },
];
const DATE_KEYS = new Set(["start_date", "end_date", "reg_deadline"]);
const URL_KEYS = new Set(["official_url", "apply_url"]);

export function OrganizerEditor({ token, event, values, fields, organizer, lastVerifiedAt }: OrganizerEditorProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [form, setForm] = useState<Record<string, string>>({ ...values });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; applied: string[]; errors: string[]; message: string } | null>(null);

  const changed = useMemo(() => {
    const out: Record<string, string> = {};
    for (const f of fields) {
      const a = (form[f.key] ?? "").trim();
      const b = (values[f.key] ?? "").trim();
      if (a !== b) out[f.key] = a;
    }
    return out;
  }, [form, fields, values]);
  const changedCount = Object.keys(changed).length;

  function set(key: string, v: string) {
    setForm((f) => ({ ...f, [key]: v }));
    if (result) setResult(null);
  }

  async function save() {
    if (changedCount === 0) return;
    setSaving(true);
    setResult(null);
    try {
      const res = await fetch(`/api/organizer/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changed),
      });
      const data = (await res.json()) as { ok: boolean; applied?: string[]; errors?: string[]; error?: string };
      const applied = data.applied ?? [];
      const errors = data.errors ?? (data.error ? [data.error] : []);
      if (res.ok || res.status === 207) {
        setResult({
          ok: errors.length === 0,
          applied,
          errors,
          message: applied.length > 0 ? `已保存 ${applied.length} 项修改` + (errors.length ? `，另有 ${errors.length} 项未通过校验` : "") : errors[0] ?? "没有可保存的修改",
        });
        startTransition(() => router.refresh());
      } else {
        setResult({ ok: false, applied: [], errors, message: errors[0] ?? "保存失败，请稍后重试" });
      }
    } catch {
      setResult({ ok: false, applied: [], errors: [], message: "网络异常，请稍后重试" });
    } finally {
      setSaving(false);
    }
  }

  const labelOf = (k: string) => fields.find((f) => f.key === k)?.label ?? k;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <form
        className="min-w-0 rounded-card border border-line bg-surface p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] font-bold">可编辑字段</h2>
          <span className="font-mono text-[12px] text-faint">{changedCount ? `${changedCount} 项待保存` : "未修改"}</span>
        </div>
        <p className="mt-1 text-[12.5px] text-muted">留空表示「不注明」。每个字段都必须是你能在官方页面核实的信息。</p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.key} className={f.key === "title" || f.key === "eligibility_raw" || f.key === "prize_raw" ? "block sm:col-span-2" : "block"}>
              <span className="mb-1 flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold text-ink">{f.label}</span>
                <span className="truncate text-[11.5px] font-normal text-faint">{f.hint}</span>
              </span>
              {f.key === "mode" ? (
                <select value={form.mode || "unknown"} onChange={(e) => set(f.key, e.target.value)} className={input}>
                  {MODE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              ) : DATE_KEYS.has(f.key) ? (
                <input type="date" value={form[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} className={input} />
              ) : URL_KEYS.has(f.key) ? (
                <input type="url" inputMode="url" value={form[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder="https://..." className={input} />
              ) : f.key === "eligibility_raw" ? (
                <textarea rows={2} value={form[f.key] ?? ""} maxLength={500} onChange={(e) => set(f.key, e.target.value)} className="w-full rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none placeholder:text-faint focus:border-ink focus:bg-surface" />
              ) : (
                <input type="text" value={form[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} className={input} />
              )}
              {form[f.key] !== values[f.key] ? <span className="mt-1 block text-[11.5px] font-medium text-accent">已修改（原值：{values[f.key] || "（空）"}）</span> : null}
            </label>
          ))}
        </div>

        {result ? (
          <div role="status" className={`mt-5 rounded-xl border px-3.5 py-2.5 text-[13px] font-medium ${result.ok ? "border-green/30 bg-green-soft text-green" : "border-accent/30 bg-accent-soft text-accent"}`}>
            <div>{result.message}</div>
            {result.applied.length > 0 ? <div className="mt-1 font-normal">已生效：{result.applied.map(labelOf).join("、")}</div> : null}
            {result.errors.length > 0 ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 font-normal">
                {result.errors.map((e) => <li key={e}>{e}</li>)}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="max-w-sm text-[12px] leading-relaxed text-faint">保存后修改立即生效；赛事详情页会显示「最近变动」，并与其它来源的原始记录并列供核对。</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setForm({ ...values }); setResult(null); }}
              disabled={!changedCount || saving}
              className="h-[42px] rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold hover:border-ink disabled:opacity-50"
            >
              还原
            </button>
            <button type="submit" disabled={!changedCount || saving} className="h-[42px] rounded-xl bg-ink px-5 text-[14px] font-semibold text-white transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? "保存中…" : changedCount ? `保存 ${changedCount} 项修改` : "保存修改"}
            </button>
          </div>
        </div>
      </form>

      <aside className="space-y-4">
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">当前条目</div>
          <div className="mt-2 text-[15px] font-bold leading-snug">{event.title}</div>
          <div className="mt-1 text-[12.5px] text-muted">
            {event.startDate ?? "时间待定"}
            {event.endDate && event.endDate !== event.startDate ? ` → ${event.endDate}` : ""}
          </div>
          <Link href={`/events/${event.slug}`} className="mt-3 inline-block text-[13px] font-medium text-accent hover:underline">查看公开详情页 →</Link>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">认领信息</div>
          <dl className="mt-2 space-y-1.5 text-[12.5px]">
            <div className="flex justify-between gap-2"><dt className="text-faint">主办方</dt><dd className="truncate font-medium">{organizer.name}</dd></div>
            {organizer.email ? <div className="flex justify-between gap-2"><dt className="text-faint">联系邮箱</dt><dd className="truncate font-mono">{organizer.email}</dd></div> : null}
            <div className="flex justify-between gap-2"><dt className="text-faint">链接有效期至</dt><dd className="font-mono">{organizer.expiresAt.slice(0, 10)}</dd></div>
            {lastVerifiedAt ? <div className="flex justify-between gap-2"><dt className="text-faint">最近核验</dt><dd className="font-mono">{lastVerifiedAt.slice(0, 10)}</dd></div> : null}
          </dl>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">说明</div>
          <ul className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-muted">
            <li className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />你修改过的字段会被标记为主办方自述，自动采集不会再覆盖。</li>
            <li className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />每次修改都会写入公开的「最近变动」与变更 RSS，用户可追溯。</li>
            <li className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />报名截止日期必须是报名截止当天（北京时间 23:59），不要填活动结束日期。</li>
            <li className="flex gap-2"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />请不要在公开字段里填写私人手机号等敏感信息。</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}

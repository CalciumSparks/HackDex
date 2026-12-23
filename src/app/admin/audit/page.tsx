import type { Metadata } from "next";
import Link from "next/link";
import { getDb, jsonParse } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { listAudit } from "@/lib/audit";
import { AdminLoginRequired } from "../AdminNav";
import { AdminFrame } from "../AdminFrame";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "审计日志 · HackDex 管理后台",
  robots: { index: false, follow: false },
};

const ACTION_GROUPS: { prefix: string; label: string }[] = [
  { prefix: "", label: "全部" },
  { prefix: "event.", label: "赛事" },
  { prefix: "submission.", label: "投稿" },
  { prefix: "report.", label: "举报" },
  { prefix: "content.", label: "内容" },
  { prefix: "user.", label: "用户" },
  { prefix: "auth.", label: "账号 / 登录" },
  { prefix: "claim.", label: "认领" },
  { prefix: "organizer.", label: "组织者" },
];

const ACTION_LABELS: Record<string, string> = {
  "event.create": "新建赛事",
  "event.update": "编辑赛事字段",
  "event.feature": "设为精选",
  "event.unfeature": "取消精选",
  "event.hide": "隐藏赛事",
  "event.restore": "恢复赛事",
  "event.refresh": "从来源刷新",
  "event.reindex": "重建索引",
  "submission.approve": "通过投稿（新建赛事）",
  "submission.approve_merge": "通过投稿（合并到赛事）",
  "submission.reject": "驳回投稿",
  "submission.reopen": "重新打开投稿",
  "report.hide": "隐藏被举报内容",
  "report.delete": "删除被举报内容",
  "report.restore": "恢复被举报内容",
  "report.dismiss": "忽略举报",
  "content.hide": "隐藏内容",
  "content.restore": "恢复内容",
  "content.delete": "删除内容",
  "user.promote": "设为管理员",
  "user.demote": "降级为普通用户",
  "user.ban": "封禁用户",
  "user.unban": "解除封禁",
  "auth.register": "注册账号",
  "auth.login": "登录",
  "auth.login_failed": "登录失败",
  "auth.logout": "退出登录",
  "auth.profile_update": "更新资料",
  "auth.password_change": "修改密码",
  "claim.approve": "通过认领",
  "claim.reject": "驳回认领",
  "correction.resolve": "采纳纠错",
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
}

function detailSummary(raw: string | null): string {
  if (!raw) return "";
  const v = jsonParse<unknown>(raw, raw);
  if (typeof v === "string") return v.slice(0, 180);
  if (v && typeof v === "object") {
    return Object.entries(v as Record<string, unknown>)
      .filter(([, val]) => val !== null && val !== undefined && val !== "")
      .slice(0, 5)
      .map(([k, val]) => `${k}=${typeof val === "object" ? JSON.stringify(val).slice(0, 60) : String(val).slice(0, 60)}`)
      .join(" · ")
      .slice(0, 220);
  }
  return String(v).slice(0, 180);
}

export default async function AdminAuditPage({ searchParams }: Props) {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;

  const sp = await searchParams;
  const rawPrefix = Array.isArray(sp.action) ? sp.action[0] : sp.action;
  const prefix = ACTION_GROUPS.some((g) => g.prefix === rawPrefix) ? (rawPrefix ?? "") : "";

  const db = getDb();
  let rows: { id: number; actor_id: number | null; actor_label: string | null; action: string; target_type: string | null; target_id: string | null; detail: string | null; ip: string | null; created_at: string }[];
  if (!prefix) rows = listAudit(db, 300);
  else
    rows = db
      .prepare("SELECT id, actor_id, actor_label, action, target_type, target_id, detail, ip, created_at FROM audit_log WHERE action LIKE ? ORDER BY id DESC LIMIT 300")
      .all(`${prefix}%`) as typeof rows;
  const total = (db.prepare("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">审计</span>
            <span className="font-mono text-[11px] text-faint">audit_log · 只追加</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">审计日志</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            所有管理操作（赛事策展、投稿审核、举报处理、内容审核、用户角色与封禁）以及账号登录 / 注册事件都会追加到这里，记录操作者、目标对象、详情与来源 IP。共 {total} 条记录，当前显示最近 {rows.length} 条。
          </p>
        </header>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {ACTION_GROUPS.map((g) => {
            const active = prefix === g.prefix;
            return (
              <Link
                key={g.prefix || "all"}
                href={g.prefix ? `/admin/audit?action=${encodeURIComponent(g.prefix)}` : "/admin/audit"}
                className={`inline-flex h-[32px] items-center rounded-full border px-3 text-[12px] font-semibold transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:border-ink"}`}
              >
                {g.label}
              </Link>
            );
          })}
          <Link href="/api/admin/audit?limit=100" target="_blank" className="ml-auto inline-flex h-[32px] items-center rounded-full border border-line bg-surface px-3 text-[12px] font-semibold hover:border-ink">
            JSON API ↗
          </Link>
        </div>

        <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
          {rows.length === 0 ? (
            <div className="px-5 py-12 text-center text-[13.5px] text-muted">还没有该分类的审计记录。</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-[12.5px]">
                <thead className="bg-paper/70 text-[11.5px] text-faint">
                  <tr>
                    <th className="px-3 py-2 font-medium">时间</th>
                    <th className="px-2 py-2 font-medium">操作者</th>
                    <th className="px-2 py-2 font-medium">动作</th>
                    <th className="px-2 py-2 font-medium">对象</th>
                    <th className="px-2 py-2 font-medium">详情</th>
                    <th className="px-3 py-2 font-medium">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-line/70 align-top">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-faint">{fmtTime(r.created_at)}</td>
                      <td className="px-2 py-2">
                        <span className="font-medium text-ink">{r.actor_label ?? "系统"}</span>
                        {r.actor_id ? <span className="ml-1 font-mono text-[10.5px] text-faint">#{r.actor_id}</span> : null}
                      </td>
                      <td className="px-2 py-2">
                        <span className="rounded bg-ink-soft px-1.5 py-0.5 font-mono text-[11px] text-ink">{r.action}</span>
                        {ACTION_LABELS[r.action] ? <div className="mt-0.5 text-[11px] text-muted">{ACTION_LABELS[r.action]}</div> : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-[11.5px] text-muted">
                        {r.target_type ? `${r.target_type}${r.target_id ? ` #${r.target_id}` : ""}` : "—"}
                      </td>
                      <td className="max-w-[320px] px-2 py-2 text-[11.5px] text-muted">
                        <span className="break-all">{detailSummary(r.detail) || "—"}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-faint">{r.ip ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="h-10" />
      </div>
    </AdminFrame>
  );
}

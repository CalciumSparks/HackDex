import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { adminGate } from "@/lib/adminAuth";
import { AdminLoginRequired } from "./AdminNav";
import { AdminFrame } from "./AdminFrame";
import { OverviewClient } from "./OverviewClient";
import { buildOverviewData } from "./overviewData";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "管理后台 · HackDex",
  robots: { index: false, follow: false },
};

export default async function AdminOverviewPage() {
  const gate = await adminGate();
  if (!gate.allowed) return <AdminLoginRequired />;
  const db = getDb();
  const data = buildOverviewData(db);

  return (
    <AdminFrame>
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <header className="border-b border-line pb-5 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">管理后台</span>
            <span className="font-mono text-[11px] text-faint">/admin · 仅管理员可见</span>
          </div>
          <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em]">运营概览</h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
            汇总 HackDex 的赛事收录、待处理队列、近 14 天变更与投稿动态、最近一次采集结果以及字段覆盖率。
            所有管理操作都会记录到 <Link href="/admin/audit" className="font-medium text-accent hover:underline">审计日志</Link>。
          </p>
        </header>

        <OverviewClient data={{ ...data, gate: { mode: gate.mode, actor: gate.user?.handle ?? "" } }} />

        <p className="mt-8 pb-10 font-mono text-[11px] text-faint">
          鉴权：{gate.mode === "admin" ? `管理员 ${gate.user?.handle ?? ""}` : gate.mode === "open" ? "HACKDEX_ADMIN_OPEN=1（本地开放模式）" : "—"} ·
          接口 <code>/api/admin/overview</code>
        </p>
      </div>
    </AdminFrame>
  );
}

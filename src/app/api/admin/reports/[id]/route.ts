import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit } from "@/lib/audit";
import { moderateContent, recordModerationAction, type PostTargetType } from "@/lib/posts";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

interface ReportLite {
  id: number;
  target_type: PostTargetType;
  target_id: number;
  status: string;
}

/**
 * POST /api/admin/reports/[id]
 * Body: { action: "hide" | "restore" | "delete" | "dismiss", note? }
 *
 *  - hide / delete → moderate the reported content, mark THIS report resolved (and any other
 *    pending reports for the same target resolved) and write a moderation_actions row.
 *  - restore → un-hide the target (report already resolved); writes a moderation_actions row.
 *  - dismiss → mark the report dismissed without touching the content.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "举报编号无效" }, { status: 400 });

  let body: { action?: string; note?: string };
  try {
    body = (await req.json()) as { action?: string; note?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  const action = body?.action;
  if (action !== "hide" && action !== "restore" && action !== "delete" && action !== "dismiss") {
    return NextResponse.json({ ok: false, error: "action 应为 hide / restore / delete / dismiss" }, { status: 400 });
  }

  const db = getDb();
  const report = db.prepare("SELECT id, target_type, target_id, status FROM post_reports WHERE id = ?").get(id) as ReportLite | undefined;
  if (!report) return NextResponse.json({ ok: false, error: "举报不存在" }, { status: 404 });

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null;
  const ts = nowIso();
  const ip = clientIp(req);
  const actorId = gate.user?.id ?? null;

  if (action === "dismiss") {
    if (report.status !== "pending") return NextResponse.json({ ok: false, error: "该举报已处理" }, { status: 409 });
    db.prepare("UPDATE post_reports SET status = 'dismissed', resolved_at = ?, resolver_id = ? WHERE id = ?").run(ts, actorId, id);
    logAudit(db, { actorId, actorLabel: gate.actorLabel, action: "report.dismiss", targetType: "post_report", targetId: id, detail: { target_type: report.target_type, target_id: report.target_id, note }, ip });
    return NextResponse.json({ ok: true, status: "dismissed" });
  }

  const done = moderateContent(db, report.target_type, report.target_id, action);
  if (!done) return NextResponse.json({ ok: false, error: "被举报的内容已不存在" }, { status: 404 });

  recordModerationAction(db, { targetType: report.target_type, targetId: report.target_id, action, actorId, actorLabel: gate.actorLabel, note });
  logAudit(db, {
    actorId,
    actorLabel: gate.actorLabel,
    action: `report.${action}`,
    targetType: report.target_type,
    targetId: report.target_id,
    detail: { report_id: id, note },
    ip,
  });

  if (action === "hide" || action === "delete") {
    // Resolve this report and any other pending reports that point at the same content.
    db.prepare("UPDATE post_reports SET status = 'resolved', resolved_at = ?, resolver_id = ? WHERE status = 'pending' AND target_type = ? AND target_id = ?").run(ts, actorId, report.target_type, report.target_id);
  }
  return NextResponse.json({ ok: true, status: "resolved", action });
}

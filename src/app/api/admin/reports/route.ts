import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { listReports, pendingReportCount, reportReasonLabel, type PostTargetType, type ReportRow } from "@/lib/posts";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["pending", "resolved", "dismissed"]);

// Expose the report reason label so clients don't need to duplicate the mapping.
export interface AdminReportItem extends ReportRow {
  reason_label: string;
}

/**
 * GET /api/admin/reports?status=pending|resolved|dismissed&limit=
 * → { ok, items, counts: { pending, resolved, dismissed } }
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const statusRaw = (url.searchParams.get("status") ?? "pending").toLowerCase();
  const status = STATUSES.has(statusRaw) ? statusRaw : "pending";
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));
  const items: AdminReportItem[] = listReports(db, status, limit).map((r) => ({ ...r, reason_label: reportReasonLabel(r.reason) }));
  const count = (s: string) => (db.prepare("SELECT COUNT(*) AS n FROM post_reports WHERE status = ?").get(s) as { n: number }).n;
  return NextResponse.json({ ok: true, status, items, counts: { pending: pendingReportCount(db), resolved: count("resolved"), dismissed: count("dismissed") } });
}

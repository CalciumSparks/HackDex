import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["pending", "approved", "rejected", "all"]);

/**
 * GET /api/admin/submissions?status=pending|approved|rejected|all&limit=
 * → { ok, items, counts }
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const statusRaw = (url.searchParams.get("status") ?? "pending").toLowerCase();
  const status = STATUSES.has(statusRaw) ? statusRaw : "pending";
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));

  const rows =
    status === "all"
      ? db.prepare("SELECT * FROM submissions ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, id DESC LIMIT ?").all(limit)
      : db.prepare("SELECT * FROM submissions WHERE status = ? ORDER BY id DESC LIMIT ?").all(status, limit);

  const count = (s: string) => (db.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = ?").get(s) as { n: number }).n;
  return NextResponse.json({ ok: true, status, items: rows, counts: { pending: count("pending"), approved: count("approved"), rejected: count("rejected"), all: count("pending") + count("approved") + count("rejected") } });
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { listAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/audit?limit=&action=   (action = prefix filter, e.g. "event." or "user.ban")
 * → { ok, items }
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit")) || 100));
  const prefix = (url.searchParams.get("action") ?? "").trim().slice(0, 60);

  if (!prefix) return NextResponse.json({ ok: true, items: listAudit(db, limit) });

  const items = db
    .prepare("SELECT id, actor_id, actor_label, action, target_type, target_id, detail, ip, created_at FROM audit_log WHERE action LIKE ? ORDER BY id DESC LIMIT ?")
    .all(`${prefix}%`, limit);
  return NextResponse.json({ ok: true, items });
}

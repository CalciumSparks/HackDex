import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { buildOverviewData } from "@/app/admin/overviewData";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/overview
 * → dashboard metrics: counts, pending queues, 14-day series, recent audit, last ingest run, field coverage.
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const data = buildOverviewData(getDb());
  return NextResponse.json({ ok: true, ...data, gate: { mode: gate.mode, actor: gate.actorLabel } });
}

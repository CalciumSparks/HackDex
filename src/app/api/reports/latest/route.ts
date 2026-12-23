import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { computeRankings, currentPeriodKey, getLatestReport, saveReport, computeReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "public, max-age=300, s-maxage=600",
  "Access-Control-Allow-Origin": "*",
};

/**
 * GET /api/reports/latest — the latest persisted monthly snapshot + live rankings.
 * If no snapshot has been generated yet (fresh DB), one is computed and persisted lazily
 * for the current month so the endpoint and /reports always have a report to show.
 */
export async function GET() {
  const db = getDb();
  const now = new Date();
  let report = getLatestReport(db);
  if (!report) {
    const periodKey = currentPeriodKey(now);
    const fresh = computeReport(db, now, periodKey);
    saveReport(db, fresh);
    report = { ...fresh, kind: "monthly", createdAt: now.toISOString() };
  }
  const rankings = computeRankings(db, now);
  return NextResponse.json(
    {
      generatedAt: new Date().toISOString(),
      period: report.periodKey,
      createdAt: report.createdAt,
      report,
      rankings,
    },
    { headers: HEADERS },
  );
}

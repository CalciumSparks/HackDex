import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { computeRankings, getReport, isValidPeriod } from "@/lib/reports";

export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "public, max-age=300, s-maxage=600",
  "Access-Control-Allow-Origin": "*",
};

/** GET /api/reports/:period — a persisted monthly snapshot (period = YYYY-MM). */
export async function GET(_req: Request, ctx: { params: Promise<{ period: string }> }) {
  const { period } = await ctx.params;
  if (!isValidPeriod(period)) {
    return NextResponse.json({ error: "invalid_period", message: "period must be YYYY-MM" }, { status: 400, headers: HEADERS });
  }
  const db = getDb();
  const report = getReport(db, period);
  if (!report) {
    return NextResponse.json({ error: "not_found", period }, { status: 404, headers: HEADERS });
  }
  return NextResponse.json(
    {
      generatedAt: new Date().toISOString(),
      period,
      report,
      rankings: computeRankings(db, new Date()),
    },
    { headers: HEADERS },
  );
}

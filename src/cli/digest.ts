/**
 * Monthly data report + rankings digest CLI.
 *
 *   npm run digest                       → compute current month, UPSERT digest_runs,
 *                                          write data/export/report-YYYY-MM.md + data/export/reports.json
 *   npm run digest -- --period 2026-12   → explicit period
 *   npm run digest -- --json             → print JSON (report + rankings + archive) instead of the summary
 *   npm run digest -- --no-save          → compute + print only, no DB write / files
 *
 * The snapshot is a point-in-time snapshot: re-running for the same period replaces the
 * existing row (kind='monthly', period_key=YYYY-MM) and rewrites the export files.
 */
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../lib/db";
import {
  computeRankings,
  computeReport,
  currentPeriodKey,
  isValidPeriod,
  listReports,
  saveReport,
} from "../lib/reports";

function argValue(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

const wantJson = process.argv.includes("--json");
const noSave = process.argv.includes("--no-save");
const periodArg = argValue("--period");
const now = new Date();
const periodKey = periodArg ?? currentPeriodKey(now);
if (!isValidPeriod(periodKey)) {
  console.error(`Invalid --period "${periodKey}" — expected YYYY-MM, e.g. ${currentPeriodKey(now)}`);
  process.exit(1);
}

const db = openDb();
const report = computeReport(db, now, periodKey);
const rankings = computeRankings(db, now);

let saved: { id: number; createdAt: string } | null = null;
if (!noSave) {
  saved = saveReport(db, report);
  const outDir = path.join(process.cwd(), "data", "export");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `report-${periodKey}.md`), report.markdown);
  fs.writeFileSync(
    path.join(outDir, "reports.json"),
    JSON.stringify(
      {
        generated_at: report.generatedAt,
        site: "HackDex",
        period: periodKey,
        report,
        rankings,
        schema_version: "1.0",
      },
      null,
      1,
    ),
  );
}

const history = listReports(db);

if (wantJson) {
  console.log(JSON.stringify({ saved, report, rankings, history }, null, 2));
} else {
  const s = report.stats;
  console.log(`\nHackDex monthly digest — ${periodKey} (generated ${report.generatedAt})`);
  console.log(`  active canonical events : ${s.totalActive}`);
  console.log(`  live now                : ${s.liveNow}`);
  console.log(`  starting in ${periodKey}    : ${s.startingInMonth}`);
  console.log(`  created in ${periodKey}     : ${s.createdInMonth}`);
  console.log(`  ended / closed          : ${s.endedCount} / ${s.closedCount}`);
  console.log(`  multi-source            : ${s.multiSourceCount} (${(s.multiSourceShare * 100).toFixed(1)}%)`);
  console.log(`  avg quality             : ${s.avgQuality ?? "-"}`);
  console.log(`  avg / median prize CNY  : ${s.avgPrizeCny ?? "-"} / ${s.medianPrizeCny ?? "-"}`);
  console.log(`  auto-merged / pending   : ${s.autoMergedCount} / ${s.reviewQueuePending}`);
  console.log(`  deadline 7/14/30d       : ${s.deadline.within7} / ${s.deadline.within14} / ${s.deadline.within30}`);
  console.log(`  fee free/paid/unknown   : ${s.byFee.free} / ${s.byFee.paid} / ${s.byFee.unknown}`);
  console.log("\n  top categories:", s.byCategory.slice(0, 5).map((c) => `${c.label}(${c.count})`).join("  "));
  console.log("  top countries :", s.byCountry.slice(0, 5).map((c) => `${c.label}(${c.count})`).join("  "));
  console.log("  top sources   :", s.bySource.slice(0, 5).map((c) => `${c.source_id}(${c.records})`).join("  "));
  console.log("\n  top prize     :", rankings.topPrize.slice(0, 3).map((e) => `${e.title.slice(0, 24)} ¥${e.prize_cny}`).join(" | "));
  console.log("  closing soon  :", rankings.closingSoon.slice(0, 3).map((e) => `${e.title.slice(0, 24)} (${e.days_left ?? "?"}d)`).join(" | "));
  console.log("  most sources  :", rankings.mostSources.slice(0, 3).map((e) => `${e.title.slice(0, 24)} (${e.source_count})`).join(" | "));
  console.log("\n  top cities    :", rankings.topCities.slice(0, 5).map((c) => `${c.city}(${c.count})`).join("  "));
  console.log("  top categories:", rankings.topCategories.slice(0, 5).map((c) => `${c.label}(${c.count})`).join("  "));
  if (saved) {
    console.log(`\n  saved snapshot digest_runs#${saved.id} (kind=monthly, period_key=${periodKey})`);
    console.log(`  wrote data/export/report-${periodKey}.md + data/export/reports.json`);
  } else {
    console.log("\n  --no-save: nothing written");
  }
  console.log(`  archived periods: ${history.map((h) => h.periodKey).join(", ") || "(none)"}`);
}
db.close();

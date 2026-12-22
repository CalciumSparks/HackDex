/** Index health report: sources, field coverage, status mix, duplicate metrics, top cities/categories. */
import { openDb } from "../lib/db";
import { getIndexStats, searchEvents, DEFAULT_QUERY } from "../lib/search";
import { CATEGORIES } from "../lib/taxonomy";

const db = openDb();
const one = <T,>(sql: string, ...p: never[]): T => db.prepare(sql).get(...p) as T;
const all = <T,>(sql: string, ...p: never[]): T[] => db.prepare(sql).all(...p) as T[];

const stats = getIndexStats(db);
console.log(`\nHackDex index health — ${new Date().toISOString()}\n`);
console.log(`canonical active events : ${stats.total}`);
console.log(`live (open/ongoing)     : ${stats.live}`);
console.log(`closing within 7 days   : ${stats.closing7}`);
console.log(`Chinese-locale events   : ${stats.zh}`);
console.log(`sources enabled         : ${stats.sources}`);
console.log(`last ingest finished    : ${stats.lastIngestAt ?? "never"}`);
console.log(`cities / countries      : ${stats.cities} / ${stats.countries}`);

console.log("\n── Sources ──");
const src = all<{ id: string; name: string; trust: number; active: number; events: number; merged: number; last_status: string | null; last_run_at: string | null; last_error: string | null }>(
  `SELECT s.id, s.name, s.trust_weight AS trust, s.last_status, s.last_run_at, s.last_error,
     (SELECT COUNT(*) FROM event_sources es WHERE es.source_id = s.id AND es.is_active = 1) AS active,
     (SELECT COUNT(DISTINCT es.event_id) FROM event_sources es WHERE es.source_id = s.id AND es.is_active = 1) AS events,
     (SELECT COUNT(*) FROM event_sources es JOIN events e ON e.id = es.event_id WHERE es.source_id = s.id AND e.source_count > 1) AS merged
   FROM sources s ORDER BY s.trust_weight DESC`,
);
for (const r of src) {
  console.log(`${r.id.padEnd(16)} trust ${r.trust.toFixed(2)}  active ${String(r.active).padStart(4)}  events ${String(r.events).padStart(4)}  x-checked ${String(r.merged).padStart(4)}  ${r.last_status ?? "-"}${r.last_error ? "  ERR " + r.last_error.slice(0, 60) : ""}`);
}

console.log("\n── Field coverage (active events) ──");
const cov = one<Record<string, number>>(
  `SELECT COUNT(*) AS total, SUM(start_date IS NOT NULL) AS start_date, SUM(reg_deadline IS NOT NULL) AS reg_deadline, SUM(organizer IS NOT NULL) AS organizer,
          SUM(mode != 'unknown') AS mode, SUM(city IS NOT NULL OR mode = 'online') AS place, SUM(country_code IS NOT NULL) AS country,
          SUM(prize_cny IS NOT NULL AND prize_cny > 0) AS prize_cny, SUM(description IS NOT NULL) AS description, SUM(cover_image IS NOT NULL) AS cover,
          SUM(eligibility_raw IS NOT NULL) AS eligibility, SUM(team_min IS NOT NULL) AS team, SUM(lat IS NOT NULL) AS coords, SUM(julianday(reg_deadline) < julianday('now')) AS deadline_passed
   FROM events WHERE is_active = 1 AND merged_into IS NULL`,
);
const total = cov.total || 1;
for (const [k, v] of Object.entries(cov)) if (k !== "total") console.log(`  ${k.padEnd(16)} ${String(v).padStart(4)}  ${String(Math.round((v / total) * 100)).padStart(3)}%`);

console.log("\n── Status mix (live view) ──");
const live = searchEvents(db, { ...DEFAULT_QUERY, pageSize: 1 });
for (const b of live.facets.statuses) console.log(`  ${b.label.padEnd(10)} ${b.count}`);
console.log("\n── Categories (live view) ──");
for (const c of CATEGORIES) {
  const n = live.facets.categories.find((x) => x.key === c.slug)?.count ?? 0;
  console.log(`  ${c.zh.padEnd(8)} ${n}`);
}
console.log("\n── Top cities (live) ──");
console.log("  " + live.facets.cities.slice(0, 10).map((b) => `${b.label}(${b.count})`).join("  "));

console.log("\n── Data quality ──");
const dq = one<{ merged: number; pending: number; rejected: number; multi: number; dead: number; stale14: number; quality_avg: number | null; runs: number }>(
  `SELECT
     (SELECT COUNT(*) FROM events WHERE merged_into IS NOT NULL) AS merged,
     (SELECT COUNT(*) FROM merge_candidates WHERE decision = 'pending') AS pending,
     (SELECT COUNT(*) FROM merge_candidates WHERE decision = 'rejected') AS rejected,
     (SELECT COUNT(*) FROM events WHERE is_active = 1 AND merged_into IS NULL AND source_count > 1) AS multi,
     (SELECT COUNT(*) FROM events WHERE is_active = 1 AND link_status = 'dead') AS dead,
     (SELECT COUNT(*) FROM events WHERE is_active = 1 AND merged_into IS NULL AND (last_verified_at IS NULL OR julianday(last_verified_at) < julianday('now','-14 days'))) AS stale14,
     (SELECT ROUND(AVG(quality_score),1) FROM events WHERE is_active = 1 AND merged_into IS NULL) AS quality_avg,
     (SELECT COUNT(*) FROM runs WHERE kind = 'ingest') AS runs`,
);
console.log(`  auto-merged duplicates : ${dq.merged}`);
console.log(`  cross-source events    : ${dq.multi}`);
console.log(`  review queue pending   : ${dq.pending}   rejected: ${dq.rejected}`);
console.log(`  dead links             : ${dq.dead}`);
console.log(`  stale (>14d unverified): ${dq.stale14}`);
console.log(`  avg quality score      : ${dq.quality_avg ?? "-"}`);
console.log(`  ingest runs recorded   : ${dq.runs}\n`);
const recentRuns = all<{ id: number; kind: string; started_at: string; status: string | null }>("SELECT id, kind, started_at, status FROM runs ORDER BY id DESC LIMIT 5");
console.log("── Recent runs ──");
for (const r of recentRuns) console.log(`  #${r.id} ${r.kind.padEnd(7)} ${r.status ?? ""}  ${r.started_at}`);
db.close();

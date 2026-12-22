/**
 * Duplicate review CLI.
 *   npm run dedupe                 → list the pending review queue
 *   npm run dedupe -- --scan       → re-run duplicate detection over the whole index
 *   npm run dedupe -- --merge <id> → merge candidate pair #id
 *   npm run dedupe -- --reject <id>→ mark as not a duplicate
 */
import { openDb } from "../lib/db";
import { mergeEvents, resolveDuplicates, reindexAll } from "../lib/ingest/pipeline";

const args = process.argv.slice(2);
const db = openDb();

function showQueue() {
  const rows = db
    .prepare(
      `SELECT m.id, m.score, m.title_score, m.reasons, a.title AS a_title, a.start_date AS a_date, a.country_code AS a_cc,
              b.title AS b_title, b.start_date AS b_date, b.country_code AS b_cc
       FROM merge_candidates m JOIN events a ON a.id = m.event_a JOIN events b ON b.id = m.event_b
       WHERE m.decision = 'pending' ORDER BY m.score DESC, m.id`,
    )
    .all() as { id: number; score: number; title_score: number; reasons: string; a_title: string; a_date: string | null; a_cc: string | null; b_title: string; b_date: string | null; b_cc: string | null }[];
  if (rows.length === 0) {
    console.log("review queue is empty.");
    return;
  }
  console.log(`${rows.length} pending duplicate candidates:\n`);
  for (const r of rows) {
    console.log(`#${r.id}  score ${r.score.toFixed(2)}  title ${r.title_score.toFixed(2)}  [${r.reasons}]`);
    console.log(`    A: ${r.a_title}  (${r.a_date ?? "?"}, ${r.a_cc ?? "?"})`);
    console.log(`    B: ${r.b_title}  (${r.b_date ?? "?"}, ${r.b_cc ?? "?"})`);
  }
}

if (args.includes("--scan")) {
  const r = resolveDuplicates(db, { log: console.log });
  reindexAll(db);
  console.log("scan:", r);
  showQueue();
} else if (args.includes("--merge")) {
  const id = Number(args[args.indexOf("--merge") + 1]);
  const row = db.prepare("SELECT event_a, event_b FROM merge_candidates WHERE id = ?").get(id) as { event_a: number; event_b: number } | undefined;
  if (!row) { console.error("no such candidate", id); process.exit(1); }
  const ok = mergeEvents(db, row.event_a, row.event_b, "manual", 1, "cli manual merge");
  console.log(ok ? `merged candidate #${id}` : `could not merge #${id}`);
} else if (args.includes("--reject")) {
  const id = Number(args[args.indexOf("--reject") + 1]);
  db.prepare("UPDATE merge_candidates SET decision = 'rejected', resolved_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  console.log(`rejected candidate #${id}`);
} else {
  showQueue();
}
db.close();

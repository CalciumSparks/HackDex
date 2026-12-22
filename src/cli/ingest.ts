import { openDb } from "../lib/db";
import { runIngest } from "../lib/ingest/pipeline";

function parseArgs(argv: string[]): { only: string[]; quick: boolean; merge: boolean } {
  const only: string[] = [];
  let quick = false;
  let merge = true;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--only") {
      only.push(...(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
    } else if (a.startsWith("--only=")) {
      only.push(...a.slice(7).split(",").map((s) => s.trim()).filter(Boolean));
    } else if (a === "--quick") quick = true;
    else if (a === "--no-merge") merge = false;
  }
  return { only, quick, merge };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const db = openDb();
  const t0 = Date.now();
  console.log(`HackDex ingest — ${new Date().toISOString()}${args.only.length ? ` (only: ${args.only.join(", ")})` : ""}`);
  const result = await runIngest(db, { only: args.only, quick: args.quick, log: (m) => console.log(m) });
  console.log("\n=== Summary ===");
  for (const s of result.sources) {
    console.log(
      `${s.sourceId.padEnd(16)} fetched ${String(s.fetched).padStart(4)} | new ${String(s.created).padStart(3)} | attached ${String(s.attached).padStart(3)} | updated ${String(s.updated).padStart(3)} | unchanged ${String(s.unchanged).padStart(4)} | off ${String(s.deactivated).padStart(2)} | ${(s.durationMs / 1000).toFixed(1)}s${s.errors.length ? ` | errors: ${s.errors.slice(0, 2).join("; ")}` : ""}`,
    );
  }
  console.log(`Auto-merged duplicates: ${result.autoMerged} | New review candidates: ${result.candidatesAdded}`);
  console.log(`Canonical active events: ${result.totalEvents}`);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

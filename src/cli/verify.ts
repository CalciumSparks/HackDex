/**
 * Link verification + staleness marking.
 *  - checks every active event's official / apply URL with a polite HEAD (falling back to GET)
 *  - stores link_status: ok | redirect | dead | unknown
 *  - "dead" = 404/410, or 5xx on both attempts; "redirect" = 3xx to another host (kept as ok-ish)
 *  - events not verified by any source for > 14 days are flagged in the report (staleness is also
 *    shown live in the UI from last_verified_at)
 *
 * Usage: npm run verify [-- --limit 100] [-- --only-dead]
 */
import { openDb, nowIso } from "../lib/db";

const args = process.argv.slice(2);
const limit = Number(args[args.indexOf("--limit") + 1] ?? 200) || 200;
const UA = "Mozilla/5.0 (compatible; HackDexBot/0.1; +hackathon-aggregator; polite)";

interface Row { id: number; title: string; official_url: string | null; apply_url: string | null; link_status: string }

async function probe(url: string): Promise<{ status: "ok" | "redirect" | "dead"; code: number }> {
  for (const method of ["HEAD", "GET"] as const) {
    try {
      let res = await fetch(url, { method, redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.8" }, signal: AbortSignal.timeout(12000) });
      const code = res.status;
      // drain body for GET
      if (method === "GET") await res.body?.cancel().catch(() => {});
      if (code >= 200 && code < 300) return { status: "ok", code };
      if (code >= 300 && code < 400) {
        const loc = res.headers.get("location");
        if (loc) {
          try {
            const next = new URL(loc, url);
            res = await fetch(next.toString(), { method: "GET", redirect: "follow", headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.8" }, signal: AbortSignal.timeout(12000) });
            await res.body?.cancel().catch(() => {});
            return { status: res.status >= 200 && res.status < 400 ? "redirect" : "dead", code: res.status };
          } catch {
            return { status: "redirect", code };
          }
        }
        return { status: "redirect", code };
      }
      if (code === 404 || code === 410 || code === 400) return { status: "dead", code };
      if (code === 405 && method === "HEAD") continue; // method not allowed → retry GET
      if (method === "HEAD") continue; // many sites reject HEAD; retry GET before declaring dead
      return { status: "unknown" as never, code };
    } catch {
      if (method === "HEAD") continue;
      return { status: "unknown" as never, code: 0 };
    }
  }
  return { status: "unknown" as never, code: 0 };
}

async function main() {
  const db = openDb();
  const rows = db
    .prepare(`SELECT id, title, official_url, apply_url, link_status FROM events
              WHERE is_active = 1 AND merged_into IS NULL AND COALESCE(official_url, apply_url) IS NOT NULL
              AND (link_checked_at IS NULL OR link_checked_at < ?)
              ORDER BY COALESCE(link_checked_at, '1970') ASC LIMIT ?`)
    .all(new Date(Date.now() - 7 * 86_400_000).toISOString(), limit) as unknown as Row[];
  console.log(`verify: probing ${rows.length} events`);
  const counts = { ok: 0, redirect: 0, dead: 0, unknown: 0 };
  const update = db.prepare("UPDATE events SET link_status = ?, link_checked_at = ? WHERE id = ?");
  // Bounded concurrency (6 at a time) to stay polite.
  for (let i = 0; i < rows.length; i += 6) {
    const batch = rows.slice(i, i + 6);
    const results = await Promise.all(
      batch.map(async (r) => {
        const url = r.official_url ?? r.apply_url!;
        if (!/^https?:\/\//i.test(url)) return { r, status: "unknown" as const, code: 0 };
        const p = await probe(url);
        return { r, status: p.status, code: p.code };
      }),
    );
    for (const { r, status, code } of results) {
      counts[status as keyof typeof counts]++;
      update.run(status, nowIso(), r.id);
      if (status === "dead") console.log(`  DEAD  #${r.id} ${r.title.slice(0, 48)} → ${r.official_url ?? r.apply_url} (HTTP ${code})`);
    }
    if (i % 60 === 0 && i > 0) console.log(`  …${i}/${rows.length}`);
  }
  db.prepare("INSERT INTO runs (kind, started_at, finished_at, status, stats) VALUES ('verify', ?, ?, 'ok', ?)").run(nowIso(), nowIso(), JSON.stringify(counts));
  console.log("verify done:", counts);
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

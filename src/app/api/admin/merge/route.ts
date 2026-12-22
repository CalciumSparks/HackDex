import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { mergeEvents, refreshEvent, resolveDuplicates, reindexAll } from "@/lib/ingest/pipeline";

export const dynamic = "force-dynamic";

interface Body {
  action?: "merge" | "reject" | "reopen" | "refresh" | "scan";
  a?: number;
  b?: number;
  id?: number;
}

/**
 * Local review-queue actions (no auth in this MVP build — it binds to localhost).
 *  - { action: "merge", id }   merge the candidate pair (event_a + event_b)
 *  - { action: "reject", id }  mark as "not a duplicate"
 *  - { action: "scan" }        re-run duplicate detection over the whole index
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const db = getDb();

  if (body.action === "scan") {
    const r = resolveDuplicates(db, { log: () => {} });
    reindexAll(db);
    return NextResponse.json({ ok: true, ...r });
  }

  if (body.action === "merge" && body.id) {
    const row = db.prepare("SELECT event_a, event_b, decision FROM merge_candidates WHERE id = ?").get(body.id) as { event_a: number; event_b: number; decision: string } | undefined;
    if (!row) return NextResponse.json({ ok: false, error: "候选不存在" }, { status: 404 });
    if (row.decision === "merged") return NextResponse.json({ ok: true, already: true });
    const merged = mergeEvents(db, row.event_a, row.event_b, "manual", 1, "manual review");
    if (!merged) return NextResponse.json({ ok: false, error: "无法合并（可能其中一个条目已失效）" }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "reject" && body.id) {
    db.prepare("UPDATE merge_candidates SET decision = 'rejected', resolved_at = ? WHERE id = ?").run(nowIso(), body.id);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "reopen" && body.id) {
    db.prepare("UPDATE merge_candidates SET decision = 'pending', resolved_at = NULL WHERE id = ?").run(body.id);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "refresh" && body.a) {
    refreshEvent(db, body.a);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}

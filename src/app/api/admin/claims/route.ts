import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { mintOrganizerToken } from "@/lib/organizer";

export const dynamic = "force-dynamic";

interface Body {
  action?: "approve" | "reject" | "resolve" | "reopen";
  kind?: "claim" | "correction";
  id?: number | string;
  reviewer_note?: string;
  note?: string;
}

/**
 * Local review actions for organizer claims & corrections (no auth in this MVP build — same
 * model as /api/admin/merge: the admin pages bind to localhost).
 *
 *   { action: "approve", kind: "claim",      id, reviewer_note? } → claims.status = 'approved'
 *   { action: "approve", kind: "correction", id, reviewer_note? } → corrections.status = 'resolved'
 *   { action: "resolve", kind: "correction", id, reviewer_note? } → corrections.status = 'resolved'
 *   { action: "resolve", kind: "claim",      id, reviewer_note? } → claims.status = 'approved'
 *   { action: "reject",  kind: "claim"|"correction", id, reviewer_note? } → status = 'rejected'
 *   { action: "reopen",  kind: "claim"|"correction", id } → status = 'pending', reviewed_at = NULL
 *
 * Approving NEVER mutates the event itself: the reviewer is expected to apply the curated
 * change (or flip manual_override) separately once the official page is verified.
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "缺少有效的记录编号" }, { status: 400 });
  if (body.kind !== "claim" && body.kind !== "correction") return NextResponse.json({ ok: false, error: "kind 应为 claim 或 correction" }, { status: 400 });

  const note = typeof body.reviewer_note === "string" ? body.reviewer_note.trim().slice(0, 500) : typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  const db = getDb();
  const now = nowIso();

  const table = body.kind === "claim" ? "claims" : "corrections";
  const row = db.prepare(`SELECT id, status FROM ${table} WHERE id = ?`).get(id) as { id: number; status: string } | undefined;
  if (!row) return NextResponse.json({ ok: false, error: "记录不存在" }, { status: 404 });

  if (body.action === "reopen") {
    db.prepare(`UPDATE ${table} SET status = 'pending', reviewed_at = NULL${body.kind === "claim" ? ", reviewer_note = NULL" : ""} WHERE id = ?`).run(id);
    return NextResponse.json({ ok: true, status: "pending" });
  }

  let next: string;
  if (body.action === "approve") next = body.kind === "claim" ? "approved" : "resolved";
  else if (body.action === "resolve") next = body.kind === "claim" ? "approved" : "resolved";
  else if (body.action === "reject") next = "rejected";
  else return NextResponse.json({ ok: false, error: "action 应为 approve / reject / resolve / reopen" }, { status: 400 });

  if (body.kind === "claim") {
    db.prepare("UPDATE claims SET status = ?, reviewer_note = COALESCE(?, reviewer_note), reviewed_at = ? WHERE id = ?").run(next, note || null, now, id);
    // Approving a claim mints a one-time organizer edit link (shown once in the response; only its hash is stored).
    if (next === "approved") {
      const claim = db.prepare("SELECT id, event_id, organizer_name, contact_email FROM claims WHERE id = ?").get(id) as { id: number; event_id: number; organizer_name: string; contact_email: string | null } | undefined;
      if (claim) {
        const existing = db.prepare("SELECT id FROM organizer_tokens WHERE claim_id = ? AND revoked_at IS NULL AND expires_at > ?").get(claim.id, now) as { id: number } | undefined;
        if (!existing) {
          const minted = mintOrganizerToken(db, { eventId: claim.event_id, claimId: claim.id, organizerName: claim.organizer_name, contactEmail: claim.contact_email }, new Date(now));
          return NextResponse.json({ ok: true, status: next, organizer_token: { token: minted.token, path: `/organizer/${minted.token}`, expires_at: minted.expiresAt, note: "把这条编辑链接发给认领人；只显示这一次。" } });
        }
      }
    }
  } else {
    db.prepare("UPDATE corrections SET status = ?, reviewed_at = ? WHERE id = ?").run(next, now, id);
  }
  return NextResponse.json({ ok: true, status: next });
}

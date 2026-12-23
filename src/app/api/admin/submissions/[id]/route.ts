import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit, notifyUser } from "@/lib/audit";
import { approveSubmission, rejectSubmission, reopenSubmission, resolveEventRef, type SubmissionRow } from "@/lib/events-admin";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/submissions/[id] → { ok, item }
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "投稿编号无效" }, { status: 400 });
  const db = getDb();
  const item = db.prepare("SELECT * FROM submissions WHERE id = ?").get(id) as SubmissionRow | undefined;
  if (!item) return NextResponse.json({ ok: false, error: "投稿不存在" }, { status: 404 });
  const event = item.event_id ? (db.prepare("SELECT id, slug, title, is_active FROM events WHERE id = ?").get(item.event_id) as { id: number; slug: string; title: string; is_active: number } | undefined) : undefined;
  return NextResponse.json({ ok: true, item, event: event ?? null });
}

/**
 * POST /api/admin/submissions/[id]
 * Body:
 *   { action: "approve", merge_into_event_id?: number | string, merge_into?: number | string (id or slug), reviewer_note? }
 *   { action: "reject", reviewer_note? }
 *   { action: "reopen" }
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "投稿编号无效" }, { status: 400 });

  let body: { action?: string; merge_into_event_id?: number | string | null; merge_into?: number | string | null; reviewer_note?: string; note?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });

  const db = getDb();
  const row = db.prepare("SELECT id, title, status, event_id FROM submissions WHERE id = ?").get(id) as { id: number; title: string; status: string; event_id: number | null } | undefined;
  if (!row) return NextResponse.json({ ok: false, error: "投稿不存在" }, { status: 404 });
  const note = typeof body.reviewer_note === "string" ? body.reviewer_note.slice(0, 500) : typeof body.note === "string" ? body.note.slice(0, 500) : null;
  const ip = clientIp(req);
  const actor = { id: gate.user?.id ?? null, label: gate.actorLabel };

  if (body.action === "approve") {
    const refRaw = body.merge_into_event_id ?? body.merge_into ?? null;
    let mergeId: number | null = null;
    if (refRaw !== null && refRaw !== undefined && String(refRaw).trim() !== "") {
      const ref = resolveEventRef(db, refRaw);
      if (!ref) return NextResponse.json({ ok: false, error: "要合并到的赛事不存在（请输入赛事 ID 或 slug）" }, { status: 400 });
      if (ref.merged_into) return NextResponse.json({ ok: false, error: "该赛事已合并到其它条目，请填写合并后的主条目 ID" }, { status: 400 });
      mergeId = ref.id;
    }
    const result = approveSubmission(db, id, actor, { merge_into_event_id: mergeId, reviewer_note: note }, new Date());
    if (!result.ok) return NextResponse.json({ ok: false, error: result.errors.join("；") || "审核失败", errors: result.errors }, { status: 400 });
    logAudit(db, {
      actorId: gate.user?.id ?? null,
      actorLabel: gate.actorLabel,
      action: result.merged ? "submission.approve_merge" : "submission.approve",
      targetType: "submission",
      targetId: id,
      detail: { event_id: result.eventId, slug: result.slug, merged: result.merged, note },
      ip,
    });
    const full = db.prepare("SELECT user_id FROM submissions WHERE id = ?").get(id) as { user_id: number | null } | undefined;
    if (full?.user_id) {
      notifyUser(db, full.user_id, "submission", "你提交的赛事已收录", `「${row.title}」已通过审核并收录到 HackDex。`, result.slug ? `/events/${result.slug}` : null);
    }
    return NextResponse.json({ ok: true, event_id: result.eventId, slug: result.slug, merged: result.merged });
  }

  if (body.action === "reject") {
    if (row.status === "approved") {
      return NextResponse.json({ ok: false, error: "已通过的投稿不能直接驳回，请先重新打开" }, { status: 409 });
    }
    const res = rejectSubmission(db, id, note, new Date());
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
    logAudit(db, { actorId: gate.user?.id ?? null, actorLabel: gate.actorLabel, action: "submission.reject", targetType: "submission", targetId: id, detail: { note }, ip });
    const full = db.prepare("SELECT user_id FROM submissions WHERE id = ?").get(id) as { user_id: number | null } | undefined;
    if (full?.user_id) notifyUser(db, full.user_id, "submission", "你提交的赛事未通过审核", note ? `审核备注：${note}` : null, null);
    return NextResponse.json({ ok: true, status: "rejected" });
  }

  if (body.action === "reopen") {
    const res = reopenSubmission(db, id);
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
    logAudit(db, { actorId: gate.user?.id ?? null, actorLabel: gate.actorLabel, action: "submission.reopen", targetType: "submission", targetId: id, ip });
    return NextResponse.json({ ok: true, status: "pending" });
  }

  return NextResponse.json({ ok: false, error: "action 应为 approve / reject / reopen" }, { status: 400 });
}

void nowIso;

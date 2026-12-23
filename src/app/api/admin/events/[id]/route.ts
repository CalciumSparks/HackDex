import { NextResponse } from "next/server";
import { getDb, jsonParse, nowIso, transaction } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit } from "@/lib/audit";
import { setEventActive, setFeatured, updateEventFields } from "@/lib/events-admin";
import { reindexAll, refreshEvent } from "@/lib/ingest/pipeline";
import { changesForEvent } from "@/lib/changes";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * GET /api/admin/events/[id]
 * → full event row + categories / eligibility / tags + sources + last 10 changes.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "赛事编号无效" }, { status: 400 });

  const db = getDb();
  const row = db.prepare("SELECT * FROM events WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  if (!row) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });

  const categories = (db.prepare("SELECT category FROM event_categories WHERE event_id = ? ORDER BY category").all(id) as { category: string }[]).map((r) => r.category);
  const eligibility = (db.prepare("SELECT key FROM event_eligibility WHERE event_id = ? ORDER BY key").all(id) as { key: string }[]).map((r) => r.key);
  const tags = (db.prepare("SELECT tag FROM event_tags WHERE event_id = ? ORDER BY tag").all(id) as { tag: string }[]).map((r) => r.tag);
  const sources = db
    .prepare(
      `SELECT es.source_id, s.name AS source_name, es.external_id, es.source_url, es.apply_url, es.title, es.is_active, es.first_seen_at, es.last_seen_at
       FROM event_sources es LEFT JOIN sources s ON s.id = es.source_id WHERE es.event_id = ? ORDER BY es.id`,
    )
    .all(id) as Record<string, unknown>[];
  const changes = changesForEvent(db, id, 10);
  const submissions = db.prepare("SELECT id, title, status, submitter, email, reviewed_at, reviewer_note FROM submissions WHERE event_id = ? ORDER BY id DESC LIMIT 20").all(id) as Record<string, unknown>[];

  return NextResponse.json({
    ok: true,
    event: {
      ...row,
      settings: jsonParse<Record<string, unknown>>(row.settings as string | null, {}),
      field_confidence: jsonParse<Record<string, number>>(row.field_confidence as string | null, {}),
      field_sources: jsonParse<Record<string, string>>(row.field_sources as string | null, {}),
    },
    categories,
    eligibility,
    tags,
    sources,
    changes,
    submissions,
  });
}

/**
 * PATCH /api/admin/events/[id]
 * Body: whitelisted event fields (title, organizer, dates, reg_deadline, mode, city, prize_raw, urls, description,
 * categories[], eligibility[], tags[], featured, curated_note, is_active, fee_raw, ...).
 * → { ok, applied, errors }
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "赛事编号无效" }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  // Tolerate `{ patch: {...} }` as well as a flat object.
  const patch = body.patch && typeof body.patch === "object" && !Array.isArray(body.patch) ? (body.patch as Record<string, unknown>) : body;
  delete (patch as Record<string, unknown>).action;

  const db = getDb();
  const before = db.prepare("SELECT is_active, featured FROM events WHERE id = ?").get(id) as { is_active: number; featured: number } | undefined;
  if (!before) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });

  const result = updateEventFields(db, id, patch, gate.actorLabel);
  const after = db.prepare("SELECT is_active, featured FROM events WHERE id = ?").get(id) as { is_active: number; featured: number } | undefined;
  if (!result.ok && result.applied.length === 0) {
    return NextResponse.json({ ok: false, error: result.errors.join("；") || "没有可应用的修改", applied: result.applied, errors: result.errors }, { status: 400 });
  }
  if (before && after && before.is_active === 1 && after.is_active === 0) db.prepare("DELETE FROM events_fts WHERE rowid = ?").run(id);

  logAudit(db, {
    actorId: gate.user?.id ?? null,
    actorLabel: gate.actorLabel,
    action: "event.update",
    targetType: "event",
    targetId: id,
    detail: { applied: result.applied, errors: result.errors },
    ip: clientIp(req),
  });
  return NextResponse.json({ ok: result.ok, applied: result.applied, errors: result.errors }, { status: result.ok ? 200 : 400 });
}

/** DELETE /api/admin/events/[id] → soft hide (is_active = 0). */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "赛事编号无效" }, { status: 400 });

  const db = getDb();
  const res = setEventActive(db, id, false, null, nowIso());
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error ?? "操作失败" }, { status: res.error === "赛事不存在" ? 404 : 409 });
  logAudit(db, { actorId: gate.user?.id ?? null, actorLabel: gate.actorLabel, action: "event.hide", targetType: "event", targetId: id, ip: clientIp(req) });
  return NextResponse.json({ ok: true, hidden: true });
}

/**
 * POST /api/admin/events/[id]
 * Body: { action: "feature" | "unfeature" | "restore" | "refresh" | "reindex", note? }
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "赛事编号无效" }, { status: 400 });

  let body: { action?: string; note?: string };
  try {
    body = (await req.json()) as { action?: string; note?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const db = getDb();
  const exists = db.prepare("SELECT id, is_active, merged_into, manual_override FROM events WHERE id = ?").get(id) as { id: number; is_active: number; merged_into: number | null; manual_override: number } | undefined;
  if (!exists) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });

  const audit = (action: string, detail?: unknown) =>
    logAudit(db, { actorId: gate.user?.id ?? null, actorLabel: gate.actorLabel, action, targetType: "event", targetId: id, detail, ip: clientIp(req) });

  switch (body.action) {
    case "feature":
    case "unfeature": {
      const on = body.action === "feature";
      setFeatured(db, id, on, gate.actorLabel);
      audit(on ? "event.feature" : "event.unfeature");
      return NextResponse.json({ ok: true, featured: on });
    }
    case "restore": {
      const res = setEventActive(db, id, true);
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error ?? "恢复失败" }, { status: 409 });
      audit("event.restore");
      return NextResponse.json({ ok: true, is_active: 1 });
    }
    case "refresh": {
      if (exists.merged_into) return NextResponse.json({ ok: false, error: "已合并条目无法刷新" }, { status: 409 });
      if (exists.manual_override) {
        // Manual edits win: refreshEvent() respects manual_override automatically.
        refreshEvent(db, id);
      } else {
        refreshEvent(db, id, { force: true });
      }
      audit("event.refresh", { manual_override: exists.manual_override });
      return NextResponse.json({ ok: true });
    }
    case "reindex": {
      const n = transaction(db, () => reindexAll(db));
      audit("event.reindex", { indexed: n });
      return NextResponse.json({ ok: true, indexed: n });
    }
    default:
      return NextResponse.json({ ok: false, error: "action 应为 feature / unfeature / restore / refresh / reindex" }, { status: 400 });
  }
}

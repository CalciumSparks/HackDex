import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit } from "@/lib/audit";
import { createManualEvent } from "@/lib/events-admin";
import { clientIp } from "@/lib/rateLimit";
import type { AdminEventListItem } from "@/app/admin/events/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/events?q=&status=all|active|inactive&featured=1&limit=&page=
 * → { ok, items, total, page, pageSize }
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const status = url.searchParams.get("status") ?? "active";
  const featured = url.searchParams.get("featured") === "1";
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 40));
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);

  const where: string[] = ["e.merged_into IS NULL"];
  const params: (string | number)[] = [];
  if (status === "active" || status === "all" || status === "") where.push("e.is_active = 1");
  else if (status === "inactive") where.push("e.is_active = 0");
  if (featured) where.push("e.featured = 1");
  if (q) {
    where.push("(e.title LIKE ? OR e.organizer LIKE ? OR e.city LIKE ? OR e.slug LIKE ? OR CAST(e.id AS TEXT) = ?)");
    const like = `%${q}%`;
    params.push(like, like, like, like, q.replace(/^#/, ""));
  }

  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM events e ${whereSql}`).get(...(params as never[])) as { n: number }).n;
  const items = db
    .prepare(
      `SELECT e.id, e.slug, e.title, e.organizer, e.mode, e.city, e.country_code, e.start_date, e.end_date, e.reg_deadline,
              e.is_active, e.featured, e.manual_override, e.merged_into, e.source_count, e.quality_score, e.official_url,
              e.prize_raw, e.cost, e.fee_raw, e.fee_amount, e.fee_currency, e.curated_note, e.updated_at,
              (SELECT group_concat(DISTINCT es.source_id) FROM event_sources es WHERE es.event_id = e.id AND es.is_active = 1) AS sources
       FROM events e ${whereSql}
       ORDER BY (e.is_active = 0), e.featured DESC, e.updated_at DESC, e.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...(params as never[]), limit, (page - 1) * limit) as unknown as AdminEventListItem[];

  return NextResponse.json({ ok: true, items, total, page, pageSize: limit });
}

/**
 * POST /api/admin/events
 * Body: { action?: "create", title, organizer?, official_url?, apply_url?, start_date?, end_date?, reg_deadline?, mode?, city?, prize_raw?, description?, category?, fee_raw?, ... }
 * → { ok: true, id, slug }
 */
export async function POST(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (body.action !== undefined && body.action !== "create") {
    return NextResponse.json({ ok: false, error: "不支持的 action" }, { status: 400 });
  }

  const db = getDb();
  const result = createManualEvent(db, body);
  if (!result.ok || !result.id) {
    return NextResponse.json({ ok: false, error: result.errors.join("；") || "创建失败", errors: result.errors, warnings: result.warnings }, { status: 400 });
  }
  logAudit(db, {
    actorId: gate.user?.id ?? null,
    actorLabel: gate.actorLabel,
    action: "event.create",
    targetType: "event",
    targetId: result.id,
    detail: { title: String(body.title ?? "").slice(0, 120), slug: result.slug },
    ip: clientIp(req),
  });
  return NextResponse.json({ ok: true, id: result.id, slug: result.slug, warnings: result.warnings }, { status: 201 });
}

void nowIso;

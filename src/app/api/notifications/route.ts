import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { userFromRequest } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface NotificationRow {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

/**
 * GET /api/notifications  (auth required)
 * → 200 { ok: true, items: [{ id, kind, title, body, link, read_at, created_at }], unread }
 * 401 when not signed in.
 */
export async function GET(req: Request) {
  const db = getDb();
  const user = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });

  const items = db
    .prepare("SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50")
    .all(user.id) as unknown as NotificationRow[];
  const unread = (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").get(user.id) as { n: number }).n;
  return NextResponse.json({ ok: true, items, unread });
}

/**
 * POST /api/notifications  (auth required)
 * Body: { action: "read", id } | { action: "read_all" }
 * → 200 { ok: true, unread }  (plus `updated` = rows changed)
 */
export async function POST(req: Request) {
  const db = getDb();
  const user = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });

  let body: { action?: unknown; id?: unknown };
  try {
    body = (await req.json()) as { action?: unknown; id?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const now = nowIso();
  let updated = 0;
  if (body.action === "read") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "缺少有效的通知编号" }, { status: 400 });
    const res = db.prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL").run(now, id, user.id);
    updated = Number(res.changes);
    if (updated === 0) {
      const exists = db.prepare("SELECT id FROM notifications WHERE id = ? AND user_id = ?").get(id, user.id);
      if (!exists) return NextResponse.json({ ok: false, error: "通知不存在" }, { status: 404 });
    }
  } else if (body.action === "read_all") {
    const res = db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").run(now, user.id);
    updated = Number(res.changes);
  } else {
    return NextResponse.json({ ok: false, error: "action 应为 read 或 read_all" }, { status: 400 });
  }

  const unread = (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").get(user.id) as { n: number }).n;
  return NextResponse.json({ ok: true, updated, unread });
}

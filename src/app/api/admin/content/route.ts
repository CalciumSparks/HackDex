import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit } from "@/lib/audit";
import { moderateContent, recordModerationAction, type PostTargetType } from "@/lib/posts";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const TYPES = new Set(["team_post", "project", "comment"]);

interface ContentItem {
  type: PostTargetType;
  id: number;
  title: string;
  author: string | null;
  body: string | null;
  status: string;
  created_at: string;
  user_id: number | null;
  report_count: number;
  link: string | null;
  event_title?: string | null;
}

/**
 * GET /api/admin/content?type=team_post|project|comment|all&status=all|open|hidden|closed|published&q=&limit=
 * → { ok, items, counts }
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const typeRaw = (url.searchParams.get("type") ?? "all").toLowerCase();
  const type = TYPES.has(typeRaw) ? typeRaw : "all";
  const status = (url.searchParams.get("status") ?? "all").toLowerCase();
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 80));
  const like = `%${q}%`;
  const items: ContentItem[] = [];

  if (type === "all" || type === "team_post") {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (status === "open" || status === "closed" || status === "hidden") {
      where.push("tp.status = ?");
      params.push(status);
    }
    if (q) {
      where.push("(tp.author_name LIKE ? OR tp.looking_for LIKE ? OR tp.message LIKE ? OR tp.role LIKE ? OR tp.skills LIKE ? OR e.title LIKE ?)");
      params.push(like, like, like, like, like, like);
    }
    const rows = db
      .prepare(
        `SELECT tp.id, tp.author_name, tp.role, tp.skills, tp.looking_for, tp.message, tp.status, tp.created_at, tp.user_id, tp.report_count,
                e.title AS event_title, e.slug AS event_slug
         FROM team_posts tp LEFT JOIN events e ON e.id = tp.event_id
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
         ORDER BY tp.created_at DESC, tp.id DESC LIMIT ?`,
      )
      .all(...(params as never[]), limit) as Record<string, unknown>[];
    for (const r of rows) {
      items.push({
        type: "team_post",
        id: Number(r.id),
        title: `${r.author_name as string} · ${(r.event_title as string | null) ?? "赛事"}`,
        author: r.author_name as string,
        body: ((r.looking_for as string | null) || (r.message as string | null) || "").slice(0, 300) || null,
        status: String(r.status),
        created_at: String(r.created_at),
        user_id: (r.user_id as number | null) ?? null,
        report_count: Number(r.report_count ?? 0),
        link: r.event_slug ? `/events/${r.event_slug as string}/team` : "/teams",
        event_title: (r.event_title as string | null) ?? null,
      });
    }
  }

  if (type === "all" || type === "project") {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (status === "published" || status === "hidden") {
      where.push("p.status = ?");
      params.push(status);
    }
    if (q) {
      where.push("(p.title LIKE ? OR p.team_name LIKE ? OR p.summary LIKE ? OR p.members LIKE ?)");
      params.push(like, like, like, like);
    }
    const rows = db
      .prepare(
        `SELECT p.id, p.title, p.team_name, p.members, p.summary, p.status, p.created_at, p.user_id, p.report_count
         FROM projects p ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
         ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
      )
      .all(...(params as never[]), limit) as Record<string, unknown>[];
    for (const r of rows) {
      items.push({
        type: "project",
        id: Number(r.id),
        title: String(r.title),
        author: (r.team_name as string | null) ?? (r.members as string | null) ?? null,
        body: ((r.summary as string | null) ?? "").slice(0, 300) || null,
        status: String(r.status),
        created_at: String(r.created_at),
        user_id: (r.user_id as number | null) ?? null,
        report_count: Number(r.report_count ?? 0),
        link: `/projects/${r.id as number}`,
      });
    }
  }

  if (type === "all" || type === "comment") {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (status === "published" || status === "hidden") {
      where.push("c.status = ?");
      params.push(status);
    }
    if (q) {
      where.push("(c.author_name LIKE ? OR c.body LIKE ?)");
      params.push(like, like);
    }
    const rows = db
      .prepare(
        `SELECT c.id, c.target_type, c.target_id, c.author_name, c.body, c.status, c.created_at, c.user_id,
                (SELECT COUNT(*) FROM post_reports r WHERE r.target_type = 'comment' AND r.target_id = c.id AND r.status = 'pending') AS report_count
         FROM post_comments c ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
         ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
      )
      .all(...(params as never[]), limit) as Record<string, unknown>[];
    for (const r of rows) {
      const tt = String(r.target_type);
      items.push({
        type: "comment",
        id: Number(r.id),
        title: `${r.author_name as string} 的评论 · ${tt === "project" ? "作品" : "组队帖"} #${r.target_id as number}`,
        author: r.author_name as string,
        body: (r.body as string).slice(0, 300),
        status: String(r.status),
        created_at: String(r.created_at),
        user_id: (r.user_id as number | null) ?? null,
        report_count: Number(r.report_count ?? 0),
        link: tt === "project" ? `/projects/${r.target_id as number}` : null,
      });
    }
  }

  items.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return NextResponse.json({ ok: true, items: items.slice(0, limit), counts: contentCounts(db) });
}

function contentCounts(db: ReturnType<typeof getDb>) {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    teamPosts: { open: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'open'"), closed: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'closed'"), hidden: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'hidden'") },
    projects: { published: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'published'"), hidden: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'hidden'") },
    comments: { published: one("SELECT COUNT(*) AS n FROM post_comments WHERE status = 'published'"), hidden: one("SELECT COUNT(*) AS n FROM post_comments WHERE status = 'hidden'") },
  };
}

/**
 * POST /api/admin/content
 * Body: { type: "team_post" | "project" | "comment", id, action: "hide" | "restore" | "delete", note? }
 * → { ok, type, id, action }
 */
export async function POST(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  let body: { type?: string; id?: number | string; action?: string; note?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  if (!body.type || !TYPES.has(body.type)) return NextResponse.json({ ok: false, error: "type 应为 team_post / project / comment" }, { status: 400 });
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "缺少有效的编号" }, { status: 400 });
  if (body.action !== "hide" && body.action !== "restore" && body.action !== "delete") {
    return NextResponse.json({ ok: false, error: "action 应为 hide / restore / delete" }, { status: 400 });
  }

  const db = getDb();
  const type = body.type as PostTargetType;
  const done = moderateContent(db, type, id, body.action);
  if (!done) return NextResponse.json({ ok: false, error: "内容不存在" }, { status: 404 });

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null;
  const actorId = gate.user?.id ?? null;
  recordModerationAction(db, { targetType: type, targetId: id, action: body.action, actorId, actorLabel: gate.actorLabel, note });
  logAudit(db, {
    actorId,
    actorLabel: gate.actorLabel,
    action: `content.${body.action}`,
    targetType: type,
    targetId: id,
    detail: { note },
    ip: clientIp(req),
  });
  // Removing / hiding content resolves any pending reports pointing at it.
  if (body.action !== "restore") {
    db.prepare("UPDATE post_reports SET status = 'resolved', resolved_at = ?, resolver_id = ? WHERE status = 'pending' AND target_type = ? AND target_id = ?").run(nowIso(), actorId, type, id);
  }
  return NextResponse.json({ ok: true, type, id, action: body.action });
}

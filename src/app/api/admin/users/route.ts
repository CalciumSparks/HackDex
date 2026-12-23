import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/users?q=
 * → { ok, items, counts }
 * Email is visible to admins only.
 */
export async function GET(req: Request) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });

  const db = getDb();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const params: string[] = [];
  let where = "";
  if (q) {
    where = "WHERE lower(u.handle) LIKE ? OR lower(u.display_name) LIKE ? OR lower(COALESCE(u.email,'')) LIKE ? OR CAST(u.id AS TEXT) = ?";
    const like = `%${q.toLowerCase()}%`;
    params.push(like, like, like, q.replace(/^#/, ""));
  }

  const items = db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.email, u.role, u.banned_until, u.created_at, u.last_seen_at,
              (SELECT COUNT(*) FROM team_posts tp WHERE tp.user_id = u.id) AS team_posts,
              (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS projects,
              (SELECT COUNT(*) FROM post_comments c WHERE c.user_id = u.id) AS comments,
              (SELECT COUNT(*) FROM submissions s WHERE s.user_id = u.id) AS submissions
       FROM users u ${where}
       ORDER BY (u.role = 'admin') DESC, u.id DESC LIMIT 300`,
    )
    .all(...(params as never[])) as Record<string, unknown>[];

  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return NextResponse.json({
    ok: true,
    items,
    counts: {
      total: one("SELECT COUNT(*) AS n FROM users"),
      admins: one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
      banned: one("SELECT COUNT(*) AS n FROM users WHERE banned_until IS NOT NULL AND julianday(banned_until) > julianday('now')"),
    },
  });
}

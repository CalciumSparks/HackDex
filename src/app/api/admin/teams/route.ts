import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { closeTeamPost, deleteTeamPost, getTeamPost, reopenTeamPost } from "@/lib/community";

export const dynamic = "force-dynamic";

interface Body {
  action?: "close" | "reopen" | "delete";
  id?: number | string;
}

/**
 * Moderation actions for team-up posts (no auth in this MVP build — same model as
 * /api/admin/merge and /api/admin/claims: the admin pages bind to localhost).
 *
 *   { action: "close",  id } → team_posts.status = 'closed'
 *   { action: "reopen", id } → team_posts.status = 'open'
 *   { action: "delete", id } → remove the row
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "缺少有效的组队帖编号" }, { status: 400 });

  const db = getDb();
  if (!getTeamPost(db, id)) return NextResponse.json({ ok: false, error: "组队帖不存在" }, { status: 404 });

  switch (body.action) {
    case "close":
      closeTeamPost(db, id);
      return NextResponse.json({ ok: true, status: "closed" });
    case "reopen":
      reopenTeamPost(db, id);
      return NextResponse.json({ ok: true, status: "open" });
    case "delete":
      deleteTeamPost(db, id);
      return NextResponse.json({ ok: true, deleted: true });
    default:
      return NextResponse.json({ ok: false, error: "action 应为 close / reopen / delete" }, { status: 400 });
  }
}

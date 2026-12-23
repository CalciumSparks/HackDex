import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isAdmin, userFromRequest } from "@/lib/auth";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * DELETE /api/comments/[id] — hard-delete a comment.
 * Allowed for the signed-in account that authored it, or an admin. Anonymous comments
 * (user_id NULL) can only be removed by an admin.
 * → { ok: true } / 401, 403, 404
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "评论编号无效" }, { status: 400 });

  const db = getDb();
  const row = db.prepare("SELECT id, user_id FROM post_comments WHERE id = ?").get(id) as { id: number; user_id: number | null } | undefined;
  if (!row) return NextResponse.json({ ok: false, error: "评论不存在" }, { status: 404 });

  const user = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  const own = row.user_id !== null && row.user_id === user.id;
  if (!own && !isAdmin(user)) return NextResponse.json({ ok: false, error: "只能删除自己的评论" }, { status: 403 });

  db.prepare("DELETE FROM post_comments WHERE id = ?").run(id);
  return NextResponse.json({ ok: true });
}

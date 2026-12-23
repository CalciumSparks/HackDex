import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { deleteTeamPost, getTeamPost } from "@/lib/community";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** GET /api/teams/[id] → { ok: true, item } (any status; 404 when missing). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "组队帖编号无效" }, { status: 400 });

  const item = getTeamPost(getDb(), id);
  if (!item) return NextResponse.json({ ok: false, error: "组队帖不存在" }, { status: 404 });
  return NextResponse.json({ ok: true, item });
}

/**
 * DELETE /api/teams/[id] — admin-open delete (no auth in this MVP build, same model as
 * /api/admin/merge and /api/admin/claims; the admin pages bind to localhost).
 * Prefer POST /api/admin/teams { action: "delete", id } from UI code.
 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "组队帖编号无效" }, { status: 400 });

  const db = getDb();
  if (!getTeamPost(db, id)) return NextResponse.json({ ok: false, error: "组队帖不存在" }, { status: 404 });
  deleteTeamPost(db, id);
  return NextResponse.json({ ok: true });
}

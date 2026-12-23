import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isAdmin, userFromRequest } from "@/lib/auth";
import { CommunityError, deleteTeamPost, getTeamPost, setTeamPostStatus, updateTeamPost, type TeamPostPatch } from "@/lib/community";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function canManage(row: { user_id: number | null }, auth: { userId: number | null; isAdmin: boolean }): boolean {
  if (auth.isAdmin) return true;
  return auth.userId !== null && row.user_id !== null && row.user_id === auth.userId;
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
 * PATCH /api/teams/[id] — owner / admin edit or close/reopen a team-up post.
 * Body: { status?: "open" | "closed", role?, skills?, looking_for?, message?, contact? }
 * Requires the signed-in account that authored the post, or an admin.
 * → { ok: true, item }
 * Errors: 400 validation / no fields, 401 not signed in, 403 not owner, 404 missing.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "组队帖编号无效" }, { status: 400 });

  let body: (TeamPostPatch & { status?: unknown }) | null;
  try {
    body = (await req.json()) as (TeamPostPatch & { status?: unknown }) | null;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const db = getDb();
  const existing = getTeamPost(db, id);
  if (!existing) return NextResponse.json({ ok: false, error: "组队帖不存在" }, { status: 404 });

  const user = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录后再管理组队帖" }, { status: 401 });
  if (!canManage(existing, { userId: user.id, isAdmin: isAdmin(user) })) {
    return NextResponse.json({ ok: false, error: "只能管理自己发布的组队帖" }, { status: 403 });
  }

  const patch: TeamPostPatch = {};
  for (const k of ["role", "skills", "looking_for", "message", "contact"] as const) {
    if (Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined) patch[k] = body[k];
  }
  const hasStatus = Object.prototype.hasOwnProperty.call(body, "status") && body.status !== undefined;
  const hasPatch = Object.keys(patch).length > 0;
  if (!hasStatus && !hasPatch) return NextResponse.json({ ok: false, error: "没有可更新的字段" }, { status: 400 });
  if (hasStatus && body.status !== "open" && body.status !== "closed") {
    return NextResponse.json({ ok: false, error: "状态只能是 open 或 closed" }, { status: 400 });
  }

  try {
    let item = existing;
    if (hasPatch) item = updateTeamPost(db, id, patch);
    if (hasStatus) item = setTeamPostStatus(db, id, body.status as "open" | "closed");
    return NextResponse.json({ ok: true, item });
  } catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("PATCH /api/teams/[id] failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

/**
 * DELETE /api/teams/[id] — delete a team-up post.
 *  - account-owned posts (`user_id` set): the author account or an admin only.
 *  - legacy anonymous posts (`user_id` NULL): kept admin-open (same MVP model as before) so
 *    the existing admin tooling keeps working; admin UI may also use POST /api/admin/teams.
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "组队帖编号无效" }, { status: 400 });

  const db = getDb();
  const existing = getTeamPost(db, id);
  if (!existing) return NextResponse.json({ ok: false, error: "组队帖不存在" }, { status: 404 });

  if (existing.user_id !== null) {
    const user = userFromRequest(db, req);
    if (!user) return NextResponse.json({ ok: false, error: "请先登录后再管理组队帖" }, { status: 401 });
    if (!canManage(existing, { userId: user.id, isAdmin: isAdmin(user) })) {
      return NextResponse.json({ ok: false, error: "只能删除自己发布的组队帖" }, { status: 403 });
    }
  }

  deleteTeamPost(db, id);
  return NextResponse.json({ ok: true });
}

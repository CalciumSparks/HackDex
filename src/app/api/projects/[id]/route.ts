import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isAdmin, userFromRequest } from "@/lib/auth";
import {
  CommunityError,
  canManageProject,
  deleteProjectAsOwner,
  getProject,
  updateProjectAsOwner,
  type ProjectOwnerAuth,
  type ProjectPatch,
} from "@/lib/community";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const PROJECT_EDIT_FIELDS = ["title", "team_name", "members", "summary", "repo_url", "demo_url", "cover_image", "tags"] as const;

/** GET /api/projects/[id] → { ok: true, item } (never includes owner_token / contact). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "作品编号无效" }, { status: 400 });

  const item = getProject(getDb(), id);
  if (!item) return NextResponse.json({ ok: false, error: "作品不存在" }, { status: 404 });
  return NextResponse.json({ ok: true, item });
}

function authFor(req: Request, db: ReturnType<typeof getDb>, ownerToken: unknown): ProjectOwnerAuth {
  const user = userFromRequest(db, req);
  return {
    userId: user?.id ?? null,
    isAdmin: isAdmin(user),
    ownerToken: typeof ownerToken === "string" ? ownerToken : null,
  };
}

/**
 * PATCH /api/projects/[id] — edit a project.
 * Body: { owner_token?, title?, team_name?, members?, summary?, repo_url?, demo_url?, cover_image?, tags? }
 * Allowed when: signed-in owner (`user_id`), admin, or valid legacy `owner_token`.
 * Only provided fields are updated. → { ok: true, item }
 * Errors: 400 validation / no fields, 403 not owner, 404 missing.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "作品编号无效" }, { status: 400 });

  let body: (ProjectPatch & { owner_token?: unknown }) | null;
  try {
    body = (await req.json()) as (ProjectPatch & { owner_token?: unknown }) | null;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const patch: ProjectPatch = {};
  for (const k of PROJECT_EDIT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined) patch[k] = body[k];
  }

  try {
    const db = getDb();
    const item = updateProjectAsOwner(db, id, authFor(req, db, body.owner_token), patch);
    return NextResponse.json({ ok: true, item });
  } catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("PATCH /api/projects/[id] failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

/**
 * DELETE /api/projects/[id] — delete a project.
 * Allowed when: signed-in owner (`user_id`), admin, or valid legacy `owner_token`
 * (JSON body { owner_token } or query `?token=`).
 * → { ok: true }
 * Errors: 403 not owner, 404 missing.
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ ok: false, error: "作品编号无效" }, { status: 400 });

  let token: unknown = new URL(req.url).searchParams.get("token") ?? undefined;
  if (!token) {
    try {
      const text = await req.text();
      if (text) {
        const parsed = JSON.parse(text) as { owner_token?: unknown } | null;
        if (parsed && typeof parsed === "object") token = parsed.owner_token;
      }
    } catch {
      return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
    }
  }

  try {
    const db = getDb();
    deleteProjectAsOwner(db, id, authFor(req, db, token));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("DELETE /api/projects/[id] failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { updateProfile, userFromRequest, type SessionUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/me
 * → 200 { ok: true, user: SessionUser | null }
 */
export async function GET(req: Request) {
  const user = userFromRequest(getDb(), req);
  return NextResponse.json({ ok: true, user });
}

const PATCH_FIELDS = ["display_name", "bio", "city", "skills", "website"] as const;

/**
 * PATCH /api/auth/me
 * Body: { display_name?, bio?, city?, skills?, website? } (only provided fields are updated)
 * → 200 { ok: true, user }; 400 validation; 401 not signed in.
 */
export async function PATCH(req: Request) {
  const db = getDb();
  const user: SessionUser | null = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  for (const k of PATCH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, k)) patch[k] = body[k];
  }
  const result = updateProfile(db, user.id, patch);
  if (!result.ok || !result.user) return NextResponse.json({ ok: false, error: result.error ?? "更新失败" }, { status: 400 });

  logAudit(db, { actorId: user.id, actorLabel: user.handle, action: "auth.profile_update", targetType: "user", targetId: user.id, detail: { fields: Object.keys(patch) }, ip: clientIp(req) });

  return NextResponse.json({ ok: true, user: result.user });
}

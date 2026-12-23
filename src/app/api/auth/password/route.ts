import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { changePassword, createSession, revokeAllSessions, userFromRequest } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rateLimit";
import { setSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/password
 * Body: { current, next }
 * Verifies the current password, stores the new one, revokes ALL existing sessions and issues
 * a fresh session for this caller (new cookie) → 200 { ok: true, user? }.
 * Errors: 400 bad input / password too short, 401 not signed in, 403 wrong current password.
 */
export async function POST(req: Request) {
  const db = getDb();
  const user = userFromRequest(db, req);
  if (!user) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });

  let body: { current?: unknown; next?: unknown };
  try {
    body = (await req.json()) as { current?: unknown; next?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const result = changePassword(db, user.id, body.current, body.next);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error ?? "修改失败" }, { status: result.status ?? 400 });
  }

  revokeAllSessions(db, user.id);
  const session = createSession(db, user.id, req);
  logAudit(db, { actorId: user.id, actorLabel: user.handle, action: "auth.password_change", targetType: "user", targetId: user.id, ip: clientIp(req) });

  const res = NextResponse.json({ ok: true });
  setSessionCookie(res, session.token);
  return res;
}

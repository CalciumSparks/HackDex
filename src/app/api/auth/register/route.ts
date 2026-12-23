import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { registerUser, type RegisterInput } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rateLimit";
import { registerIpLimit, setSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/register
 * Body: { handle, email, password, display_name?, admin_setup_token? }
 * → 201 { ok: true, user } + Set-Cookie hackdex_session
 * Errors: 400 validation / 409 handle or email taken / 429 too many registrations (5/hour/IP).
 */
export async function POST(req: Request) {
  let body: RegisterInput;
  try {
    body = (await req.json()) as RegisterInput;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const ip = clientIp(req);
  const limit = registerIpLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "注册过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const db = getDb();
  const result = registerUser(db, { handle: body.handle, email: body.email, password: body.password, display_name: body.display_name, admin_setup_token: body.admin_setup_token }, req);
  if (!result.ok || !result.user || !result.token) {
    return NextResponse.json({ ok: false, error: result.error ?? "注册失败" }, { status: result.status ?? 400 });
  }

  logAudit(db, {
    actorId: result.user.id,
    actorLabel: result.user.handle,
    action: result.user.role === "admin" ? "auth.register_admin" : "auth.register",
    targetType: "user",
    targetId: result.user.id,
    detail: { handle: result.user.handle, role: result.user.role },
    ip,
  });

  const res = NextResponse.json({ ok: true, user: result.user }, { status: 201 });
  setSessionCookie(res, result.token);
  return res;
}

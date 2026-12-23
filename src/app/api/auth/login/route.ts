import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { authenticateUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rateLimit";
import { clearLoginFailures, loginFailureKeys, loginLockedSeconds, recordLoginFailure, setSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

interface LoginBody {
  identifier?: unknown;
  password?: unknown;
  remember?: unknown;
}

/**
 * POST /api/auth/login
 * Body: { identifier, password }  (identifier = handle or email; `remember` optional)
 * → 200 { ok: true, user } + Set-Cookie hackdex_session
 * Errors: 400 missing fields / 401 wrong credentials / 403 banned /
 *         429 too many failed attempts (10 failures / 15 min per IP or per identifier).
 */
export async function POST(req: Request) {
  let body: LoginBody;
  try {
    body = (await req.json()) as LoginBody;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const ip = clientIp(req);
  const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
  const keys = loginFailureKeys(ip, identifier);

  const lockedFor = loginLockedSeconds(keys);
  if (lockedFor > 0) {
    return NextResponse.json(
      { ok: false, error: "尝试次数过多，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(lockedFor) } },
    );
  }

  const db = getDb();
  const result = authenticateUser(db, body.identifier, body.password, req);
  const remember = body.remember !== false;

  if (!result.ok || !result.user || !result.token) {
    // Only failed credentials count toward the brute-force budget (banned accounts are not a password guess).
    if ((result.status ?? 401) === 401) {
      const failure = recordLoginFailure(keys);
      logAudit(db, { action: "auth.login_failed", actorLabel: identifier.slice(0, 60), detail: { ip, locked: failure.locked }, ip });
      if (failure.locked) {
        return NextResponse.json(
          { ok: false, error: "尝试次数过多，请稍后再试" },
          { status: 429, headers: { "Retry-After": String(failure.retryAfterSeconds) } },
        );
      }
    }
    return NextResponse.json({ ok: false, error: result.error ?? "登录失败" }, { status: result.status ?? 401 });
  }

  clearLoginFailures(keys);
  logAudit(db, {
    actorId: result.user.id,
    actorLabel: result.user.handle,
    action: "auth.login",
    targetType: "user",
    targetId: result.user.id,
    ip,
  });

  const res = NextResponse.json({ ok: true, user: result.user });
  setSessionCookie(res, result.token, remember);
  return res;
}

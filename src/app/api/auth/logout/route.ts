import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { revokeSession } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { clientIp } from "@/lib/rateLimit";
import { bearerToken, clearSessionCookie, requestSessionToken } from "@/lib/session";

export const dynamic = "force-dynamic";

function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

/**
 * POST /api/auth/logout
 * Revokes the session referenced by the cookie (and a Bearer token, if one was supplied),
 * clears the cookie, → 200 { ok: true }. Idempotent when not signed in.
 */
export async function POST(req: Request) {
  const db = getDb();
  const seen = new Set<string>();
  for (const token of [requestSessionToken(req), bearerToken(req)]) {
    if (!token || seen.has(token)) continue;
    seen.add(token);
    const row = db.prepare("SELECT user_id FROM auth_sessions WHERE token_hash = ?").get(sha256(token)) as { user_id: number } | undefined;
    if (revokeSession(db, token) && row) {
      logAudit(db, { actorId: row.user_id, action: "auth.logout", targetType: "user", targetId: row.user_id, ip: clientIp(req) });
    }
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}

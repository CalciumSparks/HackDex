import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  baseUrlFromRequest,
  deleteSubscription,
  getSubscriptionRow,
  isValidToken,
  normalizeSearchParams,
  describeQuery,
  subscriptionUrls,
  subscriptionPayload,
} from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

const HEADERS = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function notFound() {
  return NextResponse.json({ ok: false, error: "not_found" }, { status: 404, headers: HEADERS });
}

function invalidToken() {
  return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 400, headers: HEADERS });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: HEADERS });
}

/**
 * GET /api/subscribe/:token — read back the saved query (never exposes the email).
 * Also touches last_access_at.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidToken(token)) return invalidToken();
  const db = getDb();
  const row = getSubscriptionRow(db, token);
  if (!row) return notFound();
  const accessedAt = new Date().toISOString();
  db.prepare("UPDATE subscriptions SET last_access_at = ? WHERE token = ?").run(accessedAt, token);
  const { params, query } = normalizeSearchParams(row.params);
  const base = baseUrlFromRequest(_req);
  return NextResponse.json(
    {
      ok: true,
      token: row.token,
      params,
      label: describeQuery(query),
      subscription: subscriptionPayload({
        token: row.token,
        params,
        query,
        label: describeQuery(query),
        email: null,
        createdAt: row.created_at,
        lastAccessAt: accessedAt,
        urls: subscriptionUrls(row.token, base),
      }),
    },
    { headers: HEADERS },
  );
}

/** DELETE /api/subscribe/:token — unsubscribe (idempotent: unknown token → 404). */
export async function DELETE(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isValidToken(token)) return invalidToken();
  const db = getDb();
  const removed = deleteSubscription(db, token);
  if (!removed) return notFound();
  return NextResponse.json({ ok: true, deleted: true, token }, { headers: HEADERS });
}

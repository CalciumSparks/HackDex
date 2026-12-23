import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { revokeApiKey } from "@/lib/apiKeys";
import { API_VERSION, CORS_HEADERS, errorJson, limitedJson } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/v1/keys/:id — revoke an API key.
 *
 * Auth: `X-API-Key: <raw key>` (or `Authorization: Bearer <raw key>`). A caller may revoke
 * the key it authenticated with, or any key sharing the same e-mail address (same owner).
 * Revocation is immediate and permanent; the raw key stops working on the next request.
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }
  const { id } = await ctx.params;

  return limitedJson(req, db, (caller) => {
    const unauthorized = () =>
      new Response(JSON.stringify({ error: "unauthorized", message: "Send a valid X-API-Key header." }), {
        status: 401,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "WWW-Authenticate": 'Bearer realm="hackdex"' },
      });
    if (!caller.key || !caller.authenticated) return unauthorized();

    const targetId = Number(id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const row = db.prepare("SELECT id, email FROM api_keys WHERE id = ?").get(targetId) as { id: number; email: string | null } | undefined;
    const own = caller.key;
    const sameOwner = row && (row.id === own.id || (!!own.email && !!row.email && row.email === own.email));
    if (!row || !sameOwner) {
      // Do not reveal whether the id exists for keys belonging to someone else.
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const revoked = revokeApiKey(db, targetId);
    return new Response(
      JSON.stringify({
        ok: true,
        api_version: API_VERSION,
        id: targetId,
        revoked,
        revoked_at: revoked ? new Date().toISOString() : null,
        note: revoked ? "key revoked; it will no longer authenticate" : "key was already revoked",
      }),
      { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
    );
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400", "Cache-Control": "public, max-age=600" },
  });
}

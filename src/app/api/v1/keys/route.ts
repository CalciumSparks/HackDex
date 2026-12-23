import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { createApiKey, listApiKeys } from "@/lib/apiKeys";
import {
  API_VERSION,
  CORS_HEADERS,
  RATE_TIERS,
  checkMemoryLimit,
  clientIp,
  errorJson,
  limitedJson,
} from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;
const KEY_CREATE_LIMIT = 5;
const KEY_CREATE_WINDOW_MS = 60 * 60 * 1000; // 5 keys per IP per hour

/**
 * GET /api/v1/keys — list metadata of your own keys (requires a valid X-API-Key).
 * Returns every key created from the same e-mail address (or, when the key has no
 * e-mail, just that key). Secrets are never returned.
 */
export async function GET(req: Request) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }
  return limitedJson(req, db, (caller) => {
    if (!caller.key || !caller.authenticated) {
      return new Response(JSON.stringify({ error: "unauthorized", message: "Send a valid X-API-Key header." }), {
        status: 401,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "WWW-Authenticate": 'Bearer realm="hackdex"' },
      });
    }
    const own = caller.key;
    const all = listApiKeys(db, { includeRevoked: true });
    const mine = own.email ? all.filter((k) => k.email === own.email) : all.filter((k) => k.id === own.id);
    return new Response(
      JSON.stringify({
        api_version: API_VERSION,
        generated_at: new Date().toISOString(),
        tier: own.tier,
        limits: { per_minute: caller.tier.perMinute, per_day: caller.tier.perDay },
        keys: mine.map((k) => ({
          id: k.id,
          prefix: k.prefix,
          label: k.label,
          tier: k.tier,
          created_at: k.created_at,
          last_used_at: k.last_used_at,
          revoked_at: k.revoked_at,
          current: k.id === own.id,
        })),
      }),
      { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" } },
    );
  });
}

/**
 * POST /api/v1/keys  { label?, email? }  →  { ok: true, key: "hd_live_…", prefix, tier: "free", limits }
 * Creation is limited to 5 keys per IP per hour. The raw key is only shown in this response.
 */
export async function POST(req: Request) {
  let db: DatabaseSync;
  try {
    db = getDb();
  } catch {
    return errorJson(503, "service_unavailable");
  }

  // Key creation has its own IP-based quota, independent of search traffic.
  const ip = clientIp(req);
  const gate = checkMemoryLimit(`keycreate:${ip}`, KEY_CREATE_LIMIT, KEY_CREATE_WINDOW_MS);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: "rate_limited", retry_after_seconds: gate.retryAfterSeconds }), {
      status: 429,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": String(gate.retryAfterSeconds),
        ...CORS_HEADERS,
      },
    });
  }

  let body: { label?: unknown; email?: unknown } = {};
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return errorJson(413, "payload_too_large");
    if (text.trim()) {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as { label?: unknown; email?: unknown };
    }
  } catch {
    return errorJson(400, "invalid_json");
  }

  try {
    const created = createApiKey(db, body);
    const tier = RATE_TIERS.free;
    const res = new Response(
      JSON.stringify({
        ok: true,
        api_version: API_VERSION,
        key: created.key,
        prefix: created.record.prefix,
        id: created.record.id,
        label: created.record.label,
        email: created.record.email,
        tier: created.record.tier,
        limits: { per_minute: tier.perMinute, per_day: tier.perDay },
        created_at: created.record.created_at,
        note: "store it now; it won't be shown again",
      }),
      { status: 201, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
    );
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
    return res;
  } catch {
    return errorJson(503, "service_unavailable");
  }
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, "Access-Control-Max-Age": "86400", "Cache-Control": "public, max-age=600" },
  });
}

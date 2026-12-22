import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  createSubscription,
  baseUrlFromRequest,
  normalizeSearchParams,
  describeQuery,
  subscriptionUrls,
  subscriptionPayload,
  getSubscriptionRow,
  FEED_KINDS,
  FEED_KIND_LABELS,
  normalizeEmail,
  type FeedUrls,
} from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;
const GENERIC_HEADERS = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface SubscribeBody {
  params?: unknown;
  email?: unknown;
}

/**
 * GET /api/subscribe
 * Public capability document: which feed formats a saved search can be exported as.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      kinds: FEED_KINDS.map((kind) => ({
        kind,
        label: FEED_KIND_LABELS[kind],
        content_type: kind === "rss" ? "application/rss+xml" : kind === "atom" ? "application/atom+xml" : kind === "ics" ? "text/calendar" : "application/feed+json",
      })),
      endpoint: "/api/subscribe",
      method: "POST",
      body: { params: "<query string, e.g. category=ai&closing=7&sort=deadline>", email: "<optional, for deadline reminders>" },
      saved_feed_url: "/api/feeds/saved/{token}/{kind}",
      public_feed_url: "/api/feeds/{kind}?<same query params>",
      note: "POST validates and canonicalises the query params; unknown or invalid filters are dropped. Tokens contain no personal data and can be revoked with DELETE /api/subscribe/{token}.",
    },
    { headers: GENERIC_HEADERS },
  );
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: GENERIC_HEADERS });
}

/**
 * POST /api/subscribe  { params: "category=ai&closing=7", email?: "you@example.com" }
 * → 200 { ok, token, params, label, urls: { rss, atom, ics, json }, ... }
 */
export async function POST(req: Request) {
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400, headers: GENERIC_HEADERS });
  }
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413, headers: GENERIC_HEADERS });
  }

  let body: SubscribeBody = {};
  if (raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as SubscribeBody;
      else return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400, headers: GENERIC_HEADERS });
    } catch {
      // Also accept a bare query string body (e.g. content-type: application/x-www-form-urlencoded).
      if (/^[A-Za-z0-9_%\-.=&+~]*$/.test(raw)) body = { params: raw };
      else return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400, headers: GENERIC_HEADERS });
    }
  }

  if (body.params !== undefined && body.params !== null && typeof body.params !== "string" && typeof body.params !== "object") {
    return NextResponse.json({ ok: false, error: "invalid_params" }, { status: 400, headers: GENERIC_HEADERS });
  }
  if (typeof body.params === "string" && body.params.length > 4000) {
    return NextResponse.json({ ok: false, error: "params_too_long" }, { status: 400, headers: GENERIC_HEADERS });
  }
  if (body.email !== undefined && body.email !== null && typeof body.email !== "string") {
    return NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400, headers: GENERIC_HEADERS });
  }

  const paramsInput =
    typeof body.params === "string"
      ? body.params
      : body.params && typeof body.params === "object"
        ? (body.params as Record<string, string | string[] | undefined>)
        : "";
  const emailRaw = typeof body.email === "string" ? body.email : "";
  if (emailRaw.trim() && !normalizeEmail(emailRaw)) {
    return NextResponse.json({ ok: false, error: "invalid_email", message: "邮箱格式不正确（留空则只生成订阅链接，不发邮件提醒）" }, { status: 400, headers: GENERIC_HEADERS });
  }

  const db = getDb();
  const base = baseUrlFromRequest(req);
  const { token, params } = createSubscription(db, paramsInput, emailRaw || null);
  const { query } = normalizeSearchParams(params);
  const row = getSubscriptionRow(db, token);
  const urls: FeedUrls = subscriptionUrls(token, base);
  const sub = row
    ? subscriptionPayload({
        token: row.token,
        params,
        query,
        label: describeQuery(query),
        email: row.email,
        createdAt: row.created_at,
        lastAccessAt: row.last_access_at,
        urls,
      })
    : null;

  return NextResponse.json(
    {
      ok: true,
      token,
      params,
      label: describeQuery(query),
      urls,
      subscription: sub,
    },
    { status: 201, headers: GENERIC_HEADERS },
  );
}

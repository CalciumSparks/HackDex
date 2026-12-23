import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { bannedUserForRequest, createComment, getComment, listComments } from "@/lib/posts";
import { isAdmin, userFromRequest } from "@/lib/auth";
import { checkMemoryLimit, clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const COMMENT_LIMIT = { limit: 20, windowMs: 3_600_000 } as const; // 20 comments / hour / IP

function parseTarget(rawType: string | null, rawId: string | null): { type: "team_post" | "project"; id: number } | { error: string } {
  if (rawType !== "team_post" && rawType !== "project") return { error: "target_type 应为 team_post 或 project" };
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return { error: "target_id 无效" };
  return { type: rawType, id };
}

/**
 * GET /api/comments?target_type=team_post|project&target_id=N
 * Published comments for a team post or project, oldest first.
 * → { ok: true, items: [{ id, author_name, body, user_id, author_handle, created_at }] }
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const target = parseTarget(sp.get("target_type"), sp.get("target_id"));
  if ("error" in target) return NextResponse.json({ ok: false, error: target.error }, { status: 400 });

  const db = getDb();
  const user = userFromRequest(db, req);
  // Published comments for everyone; admins additionally see hidden ones (flagged with status).
  const items = listComments(db, target.type, target.id, isAdmin(user)).map((c) => ({
    id: c.id,
    author_name: c.author_name,
    body: c.body,
    user_id: c.user_id,
    author_handle: c.author_handle,
    ...(isAdmin(user) ? { status: c.status } : {}),
    created_at: c.created_at,
  }));
  return NextResponse.json({ ok: true, items });
}

/**
 * POST /api/comments — add a comment. Signed-in users comment under their display_name
 * (linked to their account); anonymous callers must provide author_name (2–40 chars).
 * Body: { target_type, target_id, body, author_name? }
 * → 201 { ok: true, id, item }
 * Errors: 400 validation, 404 target missing, 429 rate-limited.
 */
export async function POST(req: Request) {
  let body: { target_type?: unknown; target_id?: unknown; body?: unknown; author_name?: unknown } | null;
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  const target = parseTarget(typeof body.target_type === "string" ? body.target_type : null, String(body.target_id ?? ""));
  if ("error" in target) return NextResponse.json({ ok: false, error: target.error }, { status: 400 });

  const ip = clientIp(req);
  const limit = checkMemoryLimit(`comments:ip:${ip}`, COMMENT_LIMIT.limit, COMMENT_LIMIT.windowMs);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "评论过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const db = getDb();
    if (bannedUserForRequest(db, req)) {
      return NextResponse.json({ ok: false, error: "该账号已被暂停使用，暂时不能发表评论" }, { status: 403 });
    }
    // userFromRequest returns null for banned users / revoked sessions → treated as anonymous.
    const user = userFromRequest(db, req);
    const rawName = typeof body.author_name === "string" ? body.author_name.trim() : "";
    let authorName: string;
    if (user) {
      authorName = user.display_name;
    } else {
      if (rawName.length < 2 || rawName.length > 40) {
        return NextResponse.json({ ok: false, error: "请填写昵称（2–40 个字）" }, { status: 400 });
      }
      authorName = rawName;
    }
    const text = typeof body.body === "string" ? body.body : "";
    const res = createComment(db, { targetType: target.type, targetId: target.id, authorName, body: text, userId: user?.id ?? null });
    if (!res.ok || !res.id) return NextResponse.json({ ok: false, error: res.error ?? "评论失败" }, { status: res.status ?? 400 });
    const item = getComment(db, res.id);
    return NextResponse.json({ ok: true, id: res.id, item }, { status: 201 });
  } catch (e) {
    console.error("POST /api/comments failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

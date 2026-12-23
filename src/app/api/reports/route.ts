import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { createReport, type PostTargetType } from "@/lib/posts";
import { userFromRequest } from "@/lib/auth";
import { checkMemoryLimit, clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const REPORT_LIMIT = { limit: 10, windowMs: 3_600_000 } as const; // 10 reports / hour / IP

/**
 * POST /api/reports — report a team-up post, project or comment to the moderation queue.
 * Body: { target_type: "team_post" | "project" | "comment", target_id: number, reason, detail? }
 * → 201 { ok: true, id } (200 with the existing pending id when the same reporter reports twice)
 * Errors: 400 validation, 404 target missing, 429 rate-limited.
 */
export async function POST(req: Request) {
  let body: { target_type?: unknown; target_id?: unknown; reason?: unknown; detail?: unknown } | null;
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const ip = clientIp(req);
  const limit = checkMemoryLimit(`reports:ip:${ip}`, REPORT_LIMIT.limit, REPORT_LIMIT.windowMs);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "举报过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const targetType = body.target_type;
  if (targetType !== "team_post" && targetType !== "project" && targetType !== "comment") {
    return NextResponse.json({ ok: false, error: "不支持的内容类型" }, { status: 400 });
  }
  const targetId = Number(body.target_id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return NextResponse.json({ ok: false, error: "缺少有效的目标编号" }, { status: 400 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const detail = typeof body.detail === "string" ? body.detail : undefined;

  try {
    const db = getDb();
    const user = userFromRequest(db, req);
    const reporterKey = user ? `user:${user.id}` : `ip:${ip}`;
    const res = createReport(db, { target_type: targetType as PostTargetType, target_id: targetId, reason, detail, reporter_key: reporterKey });
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error ?? "举报失败" }, { status: res.status ?? 400 });
    const status = res.status ?? 201;
    return NextResponse.json({ ok: true, id: res.id, pending: status === 200, message: status === 200 ? "你已经举报过这条内容，我们正在处理。" : "已收到举报，感谢你的反馈。" }, { status });
  } catch (e) {
    console.error("POST /api/reports failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

/** GET /api/reports is not public. */
export function GET() {
  return NextResponse.json({ ok: false, error: "method_not_allowed" }, { status: 405 });
}

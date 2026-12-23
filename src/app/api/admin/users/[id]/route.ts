import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/adminAuth";
import { logAudit, notifyUser } from "@/lib/audit";
import { revokeAllSessions } from "@/lib/auth";
import { clientIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * PATCH /api/admin/users/[id]
 * Body: { action: "promote" | "demote" | "ban" | "unban", days? }
 *  - promote → role = 'admin'
 *  - demote  → role = 'user'   (cannot demote yourself or the last admin)
 *  - ban     → banned_until = now + days (default 30), all sessions revoked (cannot ban yourself or the last admin)
 *  - unban   → banned_until = NULL
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireAdmin(req);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ ok: false, error: "用户编号无效" }, { status: 400 });

  let body: { action?: string; days?: number | string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  const action = body?.action;
  if (action !== "promote" && action !== "demote" && action !== "ban" && action !== "unban") {
    return NextResponse.json({ ok: false, error: "action 应为 promote / demote / ban / unban" }, { status: 400 });
  }

  const db = getDb();
  const target = db.prepare("SELECT id, handle, role, banned_until FROM users WHERE id = ?").get(id) as { id: number; handle: string; role: string; banned_until: string | null } | undefined;
  if (!target) return NextResponse.json({ ok: false, error: "用户不存在" }, { status: 404 });

  const actorId = gate.user?.id ?? null;
  const isSelf = actorId !== null && actorId === id;
  const adminCount = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
  const ip = clientIp(req);

  if (action === "promote") {
    if (target.role === "admin") return NextResponse.json({ ok: true, role: "admin", unchanged: true });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(id);
    logAudit(db, { actorId, actorLabel: gate.actorLabel, action: "user.promote", targetType: "user", targetId: id, detail: { handle: target.handle }, ip });
    return NextResponse.json({ ok: true, role: "admin" });
  }

  if (action === "demote") {
    if (target.role !== "admin") return NextResponse.json({ ok: true, role: target.role, unchanged: true });
    if (isSelf) return NextResponse.json({ ok: false, error: "不能降级自己的管理员账号" }, { status: 400 });
    if (adminCount <= 1) return NextResponse.json({ ok: false, error: "不能降级最后一个管理员" }, { status: 400 });
    db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(id);
    logAudit(db, { actorId, actorLabel: gate.actorLabel, action: "user.demote", targetType: "user", targetId: id, detail: { handle: target.handle }, ip });
    return NextResponse.json({ ok: true, role: "user" });
  }

  if (action === "ban") {
    if (isSelf) return NextResponse.json({ ok: false, error: "不能封禁自己的账号" }, { status: 400 });
    if (target.role === "admin" && adminCount <= 1) return NextResponse.json({ ok: false, error: "不能封禁最后一个管理员" }, { status: 400 });
    const rawDays = Number(body.days);
    const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.min(3650, Math.floor(rawDays)) : 30;
    const until = new Date(Date.now() + days * 86_400_000).toISOString();
    db.prepare("UPDATE users SET banned_until = ? WHERE id = ?").run(until, id);
    revokeAllSessions(db, id);
    logAudit(db, { actorId, actorLabel: gate.actorLabel, action: "user.ban", targetType: "user", targetId: id, detail: { handle: target.handle, days, banned_until: until }, ip });
    try {
      notifyUser(db, id, "moderation", "账号已被暂停使用", `你的账号已被暂停 ${days} 天（至 ${until.slice(0, 10)}）。如有疑问请联系管理员。`, null);
    } catch {
      /* best effort */
    }
    return NextResponse.json({ ok: true, banned_until: until, days });
  }

  // unban
  db.prepare("UPDATE users SET banned_until = NULL WHERE id = ?").run(id);
  logAudit(db, { actorId, actorLabel: gate.actorLabel, action: "user.unban", targetType: "user", targetId: id, detail: { handle: target.handle }, ip });
  return NextResponse.json({ ok: true, banned_until: null });
}


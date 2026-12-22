import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { isValidEmail } from "@/lib/notify";

export const dynamic = "force-dynamic";

interface ClaimBody {
  event_id?: number | string;
  organizer_name?: string;
  contact_email?: string;
  role?: string;
  evidence_url?: string;
  message?: string;
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function httpUrl(v: string): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * POST /api/claims — organizer claim ("主办方认领 / 更正").
 * Body: { event_id, organizer_name, contact_email?, role?, evidence_url?, message? }
 * Stores a pending claim for human review. Returns { ok: true, id }.
 */
export async function POST(req: Request) {
  let body: ClaimBody;
  try {
    body = (await req.json()) as ClaimBody;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const eventId = Number(body.event_id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return NextResponse.json({ ok: false, error: "缺少有效的赛事编号" }, { status: 400 });
  }

  const organizerName = str(body.organizer_name, 160);
  if (organizerName.length < 2) {
    return NextResponse.json({ ok: false, error: "请填写主办方名称（至少 2 个字）" }, { status: 400 });
  }

  const contactEmail = str(body.contact_email, 254);
  if (contactEmail && !isValidEmail(contactEmail)) {
    return NextResponse.json({ ok: false, error: "联系邮箱格式不正确" }, { status: 400 });
  }

  const evidenceRaw = str(body.evidence_url, 500);
  const evidenceUrl = evidenceRaw ? httpUrl(evidenceRaw) : null;
  if (evidenceRaw && !evidenceUrl) {
    return NextResponse.json({ ok: false, error: "证明材料链接需为 http/https 地址" }, { status: 400 });
  }

  const role = str(body.role, 80) || null;
  const message = str(body.message, 2000) || null;

  const db = getDb();
  const ev = db.prepare("SELECT id, is_active, merged_into FROM events WHERE id = ?").get(eventId) as { id: number; is_active: number; merged_into: number | null } | undefined;
  if (!ev) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });
  if (!ev.is_active || ev.merged_into) return NextResponse.json({ ok: false, error: "该赛事已下线或已并入其他条目，无法认领" }, { status: 400 });

  // Anti-abuse: one pending claim per (event, email) per hour. Claims without email are
  // rate-limited per event only (empty-string match), which still stops naive flooding.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = db
    .prepare("SELECT id FROM claims WHERE event_id = ? AND lower(COALESCE(contact_email, '')) = lower(?) AND status = 'pending' AND created_at > ?")
    .get(eventId, contactEmail, since) as { id: number } | undefined;
  if (recent) {
    return NextResponse.json({ ok: true, id: recent.id, duplicate: true, message: "这条认领一小时前已经提交过，我们会在核对后处理。" });
  }

  const res = db
    .prepare(
      `INSERT INTO claims (event_id, organizer_name, contact_email, role, evidence_url, message, status, created_at)
       VALUES (?,?,?,?,?,?,'pending',?)`,
    )
    .run(eventId, organizerName, contactEmail || null, role, evidenceUrl, message, nowIso());

  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid), message: "已提交，我们会核对官方页面后处理" });
}

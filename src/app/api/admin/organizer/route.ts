import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { mintOrganizerToken, revokeOrganizerToken, listOrganizerTokens, TOKEN_TTL_DAYS } from "@/lib/organizer";

export const dynamic = "force-dynamic";

interface Body {
  action?: "mint" | "revoke" | "list";
  event_id?: number | string;
  organizer_name?: string;
  contact_email?: string;
  claim_id?: number;
  id?: number;
}

/**
 * Admin actions for organizer edit tokens (same no-auth localhost model as the other /api/admin/* routes).
 *   { action: "mint", event_id, organizer_name, contact_email?, claim_id? } → { ok, token, id, expires_at, path }
 *   { action: "revoke", id } → { ok, revoked }
 *   { action: "list" } → { ok, items }  (metadata only — raw tokens are never stored)
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const db = getDb();

  if (body.action === "list") {
    return NextResponse.json({ ok: true, items: listOrganizerTokens(db), ttl_days: TOKEN_TTL_DAYS });
  }

  if (body.action === "revoke") {
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ ok: false, error: "缺少有效的 token 编号" }, { status: 400 });
    return NextResponse.json({ ok: true, revoked: revokeOrganizerToken(db, id) });
  }

  if (body.action === "mint") {
    const eventId = Number(body.event_id);
    const organizerName = typeof body.organizer_name === "string" ? body.organizer_name.trim() : "";
    if (!Number.isInteger(eventId) || eventId <= 0) return NextResponse.json({ ok: false, error: "缺少有效的赛事编号" }, { status: 400 });
    if (organizerName.length < 2) return NextResponse.json({ ok: false, error: "请填写主办方名称（至少 2 个字）" }, { status: 400 });
    const ev = db.prepare("SELECT id, is_active, merged_into FROM events WHERE id = ?").get(eventId) as { id: number; is_active: number; merged_into: number | null } | undefined;
    if (!ev) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });
    if (!ev.is_active || ev.merged_into) return NextResponse.json({ ok: false, error: "该赛事已失效或已合并，无法签发编辑链接" }, { status: 409 });
    const email = typeof body.contact_email === "string" ? body.contact_email.trim().slice(0, 160) : null;
    const claimId = Number.isInteger(Number(body.claim_id)) && Number(body.claim_id) > 0 ? Number(body.claim_id) : null;
    const minted = mintOrganizerToken(db, { eventId, claimId, organizerName, contactEmail: email });
    return NextResponse.json({
      ok: true,
      id: minted.id,
      token: minted.token,
      expires_at: minted.expiresAt,
      path: `/organizer/${minted.token}`,
      note: "请把编辑链接交给已核验的主办方；链接只显示这一次，服务端仅保存其哈希。",
    });
  }

  return NextResponse.json({ ok: false, error: "action 应为 mint / revoke / list" }, { status: 400 });
}

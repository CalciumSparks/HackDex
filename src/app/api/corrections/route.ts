import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Fields a user may suggest a correction for (mirrors the select in ClaimButtons.tsx and /admin/claims). */
const CORRECTION_FIELDS = [
  "title",
  "start_date",
  "end_date",
  "reg_deadline",
  "mode",
  "city",
  "prize_raw",
  "organizer",
  "official_url",
  "eligibility_raw",
  "fee",
] as const;

interface CorrectionBody {
  event_id?: number | string;
  field?: string;
  suggested_value?: string;
  note?: string;
  contact?: string;
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * POST /api/corrections — public "纠错" form on event pages.
 * Body: { event_id, field, suggested_value, note?, contact? }
 * `field` must be one of CORRECTION_FIELDS; `suggested_value` non-empty and ≤ 500 chars.
 */
export async function POST(req: Request) {
  let body: CorrectionBody;
  try {
    body = (await req.json()) as CorrectionBody;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const eventId = Number(body.event_id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    return NextResponse.json({ ok: false, error: "缺少有效的赛事编号" }, { status: 400 });
  }

  const field = typeof body.field === "string" ? body.field.trim() : "";
  if (!(CORRECTION_FIELDS as readonly string[]).includes(field)) {
    return NextResponse.json({ ok: false, error: "不支持更正该字段" }, { status: 400 });
  }

  const suggested = str(body.suggested_value, 500);
  if (!suggested) {
    return NextResponse.json({ ok: false, error: "请填写建议的正确内容" }, { status: 400 });
  }

  // Extra shape checks for fields whose values are structured.
  if ((field === "start_date" || field === "end_date") && !/^\d{4}-\d{2}-\d{2}$/.test(suggested)) {
    return NextResponse.json({ ok: false, error: "日期格式应为 YYYY-MM-DD" }, { status: 400 });
  }
  if (field === "reg_deadline" && !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?)?$/.test(suggested)) {
    return NextResponse.json({ ok: false, error: "截止时间格式应为 YYYY-MM-DD 或 ISO 日期时间" }, { status: 400 });
  }
  if (field === "mode" && !["online", "offline", "hybrid", "unknown"].includes(suggested)) {
    return NextResponse.json({ ok: false, error: "参与形式应为 online / offline / hybrid / unknown" }, { status: 400 });
  }
  if (field === "official_url") {
    try {
      const u = new URL(suggested);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("bad protocol");
    } catch {
      return NextResponse.json({ ok: false, error: "官方链接需为 http/https 地址" }, { status: 400 });
    }
  }

  const note = str(body.note, 1000) || null;
  const contact = str(body.contact, 200) || null;

  const db = getDb();
  const ev = db.prepare("SELECT id, is_active, merged_into FROM events WHERE id = ?").get(eventId) as { id: number; is_active: number; merged_into: number | null } | undefined;
  if (!ev) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });
  if (!ev.is_active || ev.merged_into) return NextResponse.json({ ok: false, error: "该赛事已下线或已并入其他条目，无法纠错" }, { status: 400 });

  // Anti-abuse: identical pending suggestion for the same event+field within an hour.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = db
    .prepare("SELECT id FROM corrections WHERE event_id = ? AND field = ? AND suggested_value = ? AND status = 'pending' AND created_at > ?")
    .get(eventId, field, suggested, since) as { id: number } | undefined;
  if (recent) {
    return NextResponse.json({ ok: true, id: recent.id, duplicate: true, message: "同样的更正一小时前已经提交过，我们会在核对后处理。" });
  }

  const res = db
    .prepare(
      `INSERT INTO corrections (event_id, field, suggested_value, note, contact, status, created_at)
       VALUES (?,?,?,?,?,'pending',?)`,
    )
    .run(eventId, field, suggested, note, contact, nowIso());

  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid), message: "已提交，我们会核对官方页面后处理" });
}

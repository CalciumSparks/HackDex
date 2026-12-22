import { NextResponse } from "next/server";
import { getDb, nowIso } from "@/lib/db";
import { isValidEmail } from "@/lib/notify";

interface SubmitBody {
  title?: string;
  organizer?: string;
  official_url?: string;
  apply_url?: string;
  mode?: string;
  city?: string;
  start_date?: string;
  end_date?: string;
  reg_deadline?: string;
  prize_raw?: string;
  description?: string;
  fee_raw?: string;
  contact?: string;
  submitter?: string;
  email?: string;
}

const MODES = new Set(["online", "offline", "hybrid", "unknown"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function url(v: string): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  let body: SubmitBody;
  try {
    body = (await req.json()) as SubmitBody;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  const title = str(body.title, 180);
  if (title.length < 3) return NextResponse.json({ ok: false, error: "请填写赛事名称（至少 3 个字）" }, { status: 400 });

  const official = url(str(body.official_url, 500));
  const apply = url(str(body.apply_url, 500));
  if (!official && !apply) {
    return NextResponse.json({ ok: false, error: "请至少提供一个有效的官方链接或报名链接（http/https）" }, { status: 400 });
  }

  const start = str(body.start_date, 10);
  const end = str(body.end_date, 10);
  const deadline = str(body.reg_deadline, 10);
  if (start && !DATE_RE.test(start)) return NextResponse.json({ ok: false, error: "开始日期格式应为 YYYY-MM-DD" }, { status: 400 });
  if (end && !DATE_RE.test(end)) return NextResponse.json({ ok: false, error: "结束日期格式应为 YYYY-MM-DD" }, { status: 400 });
  if (deadline && !DATE_RE.test(deadline)) return NextResponse.json({ ok: false, error: "报名截止日期格式应为 YYYY-MM-DD" }, { status: 400 });
  if (start && end && end < start) return NextResponse.json({ ok: false, error: "结束日期不能早于开始日期" }, { status: 400 });

  const modeRaw = str(body.mode, 12);
  const mode = MODES.has(modeRaw) ? modeRaw : "unknown";

  // Optional reminder email ("截止前提醒"): validated loosely, stored on the submission only.
  const email = str(body.email, 254);
  if (email && !isValidEmail(email)) return NextResponse.json({ ok: false, error: "邮箱格式不正确" }, { status: 400 });

  const db = getDb();
  // Simple anti-abuse: one submission per (title + link) per hour.
  const recent = db
    .prepare("SELECT id FROM submissions WHERE lower(title) = lower(?) AND (official_url = ? OR apply_url = ?) AND created_at > ?")
    .get(title, official ?? apply, apply ?? official, new Date(Date.now() - 3600_000).toISOString()) as { id: number } | undefined;
  if (recent) {
    return NextResponse.json({ ok: true, id: recent.id, duplicate: true, message: "这条信息一小时前已经提交过，我们会在审核时合并处理。" });
  }

  const res = db
    .prepare(
      `INSERT INTO submissions (title, organizer, official_url, apply_url, mode, city, start_date, end_date, reg_deadline, prize_raw, description, fee_raw, contact, submitter, email, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)`,
    )
    .run(
      title,
      str(body.organizer, 120) || null,
      official,
      apply,
      mode,
      str(body.city, 80) || null,
      start || null,
      end || null,
      deadline || null,
      str(body.prize_raw, 200) || null,
      str(body.description, 3000) || null,
      str(body.fee_raw, 80) || null,
      str(body.contact, 200) || null,
      str(body.submitter, 120) || null,
      email || null,
      nowIso(),
    );
  return NextResponse.json({ ok: true, id: Number(res.lastInsertRowid), message: "已收到。我们会在核验来源后把它纳入索引。" });
}

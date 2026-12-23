/**
 * Unified moderation helpers for user-generated content: team posts, projects, comments.
 * Posts may be owned by an account (`user_id`) or anonymous (legacy rows, owner_token).
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";
import { readCookie, SESSION_COOKIE } from "./auth";

/**
 * Detect a signed-in session whose account is currently banned. `userFromRequest()` returns
 * null for banned accounts (so they cannot act), but write endpoints should reject their
 * requests with 403 instead of silently accepting them as an anonymous post.
 */
export function bannedUserForRequest(db: DatabaseSync, req: Request): { id: number; banned_until: string } | null {
  const authHeader = req.headers.get("authorization");
  let raw: string | null = null;
  if (authHeader && /^Bearer\s+/i.test(authHeader)) raw = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!raw) raw = readCookie(req.headers.get("cookie"), SESSION_COOKIE);
  if (!raw || raw.length < 20 || raw.length > 120) return null;
  const hash = crypto.createHash("sha256").update(raw).digest("hex");
  const row = db
    .prepare("SELECT u.id, u.banned_until, s.expires_at, s.revoked_at FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?")
    .get(hash) as { id: number; banned_until: string | null; expires_at: string; revoked_at: string | null } | undefined;
  if (!row || row.revoked_at || Date.parse(row.expires_at) < Date.now()) return null;
  if (row.banned_until && Date.parse(row.banned_until) > Date.now()) return { id: row.id, banned_until: row.banned_until };
  return null;
}

export type PostTargetType = "team_post" | "project" | "comment";

export interface PostAuth {
  /** null when the caller is anonymous */
  userId: number | null;
  isAdmin: boolean;
  /** raw owner token (projects) or session-derived ownership */
  ownerToken?: string | null;
}

export function canManagePost(
  row: { user_id?: number | null; owner_token?: string | null; author_name?: string | null },
  auth: PostAuth,
): boolean {
  if (auth.isAdmin) return true;
  if (auth.userId !== null && row.user_id != null && row.user_id === auth.userId) return true;
  if (auth.ownerToken && row.owner_token && row.owner_token === auth.ownerToken) return true;
  return false;
}

export interface ReportInput {
  target_type: PostTargetType;
  target_id: number;
  reason: string;
  detail?: string;
  reporter_key?: string;
}

const REPORT_REASONS: Record<string, string> = {
  spam: "垃圾广告",
  abuse: "骚扰 / 不当内容",
  fake: "虚假信息 / 诈骗",
  off_topic: "与赛事无关",
  other: "其他",
};
export function reportReasonLabel(r: string): string {
  return REPORT_REASONS[r] ?? r;
}
export const REPORT_REASON_KEYS = Object.keys(REPORT_REASONS);

/** Validate a report and insert; returns the new id or an error. */
export function createReport(db: DatabaseSync, input: ReportInput): { ok: boolean; id?: number; error?: string; status?: number } {
  if (!["team_post", "project", "comment"].includes(input.target_type)) return { ok: false, error: "不支持的内容类型", status: 400 };
  if (!Number.isInteger(input.target_id) || input.target_id <= 0) return { ok: false, error: "缺少有效的目标编号", status: 400 };
  if (!REPORT_REASON_KEYS.includes(input.reason)) return { ok: false, error: "请选择举报原因", status: 400 };
  const exists = targetExists(db, input.target_type, input.target_id);
  if (!exists) return { ok: false, error: "被举报的内容不存在", status: 404 };
  const detail = typeof input.detail === "string" ? input.detail.trim().slice(0, 500) || null : null;
  const key = (input.reporter_key ?? "anon").slice(0, 80);
  const dup = db.prepare("SELECT id FROM post_reports WHERE target_type = ? AND target_id = ? AND reporter_key = ? AND status = 'pending'").get(input.target_type, input.target_id, key) as { id: number } | undefined;
  if (dup) return { ok: true, id: dup.id, status: 200 };
  const res = db.prepare("INSERT INTO post_reports (target_type, target_id, reason, detail, reporter_key, status, created_at) VALUES (?,?,?,?,?,'pending',?)").run(input.target_type, input.target_id, input.reason, detail, key, nowIso());
  try {
    // Maintain the denormalised pending-report counter on the target row (best effort).
    if (input.target_type === "team_post") db.prepare("UPDATE team_posts SET report_count = COALESCE(report_count, 0) + 1 WHERE id = ?").run(input.target_id);
    else if (input.target_type === "project") db.prepare("UPDATE projects SET report_count = COALESCE(report_count, 0) + 1 WHERE id = ?").run(input.target_id);
  } catch {
    /* report_count column may be absent on very old DBs */
  }
  return { ok: true, id: Number(res.lastInsertRowid), status: 201 };
}

export function targetExists(db: DatabaseSync, type: PostTargetType, id: number): boolean {
  if (type === "team_post") return !!db.prepare("SELECT 1 FROM team_posts WHERE id = ?").get(id);
  if (type === "project") return !!db.prepare("SELECT 1 FROM projects WHERE id = ?").get(id);
  return !!db.prepare("SELECT 1 FROM post_comments WHERE id = ?").get(id);
}

export interface ReportRow {
  id: number;
  target_type: PostTargetType;
  target_id: number;
  reason: string;
  detail: string | null;
  reporter_key: string | null;
  status: string;
  created_at: string;
  resolved_at: string | null;
  resolver_id: number | null;
  target_title?: string | null;
  target_status?: string | null;
  target_preview?: string | null;
  target_link?: string | null;
}

export function listReports(db: DatabaseSync, status = "pending", limit = 100): ReportRow[] {
  const rows = db.prepare("SELECT * FROM post_reports WHERE status = ? ORDER BY id DESC LIMIT ?").all(status, limit) as unknown as ReportRow[];
  return rows.map((r) => enrichReport(db, r));
}

function enrichReport(db: DatabaseSync, r: ReportRow): ReportRow {
  let title: string | null = null;
  let status: string | null = null;
  let preview: string | null = null;
  let link: string | null = null;
  if (r.target_type === "team_post") {
    const row = db.prepare("SELECT tp.id, tp.author_name, tp.message, tp.looking_for, tp.status, tp.event_id, e.title AS event_title, e.slug FROM team_posts tp LEFT JOIN events e ON e.id = tp.event_id WHERE tp.id = ?").get(r.target_id) as { id: number; author_name: string; message: string | null; looking_for: string | null; status: string; event_title: string | null; slug: string | null } | undefined;
    if (row) {
      title = `${row.author_name} · ${row.event_title ?? "赛事"}`;
      preview = (row.looking_for || row.message || "").slice(0, 140);
      status = row.status;
      link = row.slug ? `/events/${row.slug}/team` : "/teams";
    }
  } else if (r.target_type === "project") {
    const row = db.prepare("SELECT id, title, summary, status, team_name FROM projects WHERE id = ?").get(r.target_id) as { id: number; title: string; summary: string | null; status: string; team_name: string | null } | undefined;
    if (row) {
      title = row.title;
      preview = (row.summary ?? "").slice(0, 140);
      status = row.status;
      link = `/projects/${row.id}`;
    }
  } else {
    const row = db.prepare("SELECT id, author_name, body, status FROM post_comments WHERE id = ?").get(r.target_id) as { id: number; author_name: string; body: string; status: string } | undefined;
    if (row) {
      title = `${row.author_name} 的评论`;
      preview = row.body.slice(0, 140);
      status = row.status;
    }
  }
  return { ...r, target_title: title, target_status: status, target_preview: preview, target_link: link };
}

/** Apply a moderation action to the target content. Returns false when the target is missing. */
export function moderateContent(db: DatabaseSync, type: PostTargetType, id: number, action: "hide" | "restore" | "delete"): boolean {
  const now = nowIso();
  if (type === "team_post") {
    const exists = db.prepare("SELECT id FROM team_posts WHERE id = ?").get(id);
    if (!exists) return false;
    if (action === "hide") db.prepare("UPDATE team_posts SET status = 'hidden', updated_at = ? WHERE id = ?").run(now, id);
    else if (action === "restore") db.prepare("UPDATE team_posts SET status = 'open', updated_at = ? WHERE id = ?").run(now, id);
    else db.prepare("DELETE FROM team_posts WHERE id = ?").run(id);
    return true;
  }
  if (type === "project") {
    const exists = db.prepare("SELECT id FROM projects WHERE id = ?").get(id);
    if (!exists) return false;
    if (action === "hide") db.prepare("UPDATE projects SET status = 'hidden', updated_at = ? WHERE id = ?").run(now, id);
    else if (action === "restore") db.prepare("UPDATE projects SET status = 'published', updated_at = ? WHERE id = ?").run(now, id);
    else db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    return true;
  }
  const exists = db.prepare("SELECT id FROM post_comments WHERE id = ?").get(id);
  if (!exists) return false;
  if (action === "hide") db.prepare("UPDATE post_comments SET status = 'hidden' WHERE id = ?").run(id);
  else if (action === "restore") db.prepare("UPDATE post_comments SET status = 'published' WHERE id = ?").run(id);
  else db.prepare("DELETE FROM post_comments WHERE id = ?").run(id);
  return true;
}

export function recordModerationAction(db: DatabaseSync, input: { targetType: PostTargetType; targetId: number; action: string; actorId?: number | null; actorLabel?: string | null; note?: string | null }): void {
  try {
    db.prepare("INSERT INTO moderation_actions (target_type, target_id, action, actor_id, actor_label, note, created_at) VALUES (?,?,?,?,?,?,?)").run(
      input.targetType,
      input.targetId,
      input.action,
      input.actorId ?? null,
      input.actorLabel ?? null,
      input.note?.slice(0, 500) ?? null,
      nowIso(),
    );
  } catch {
    /* best effort */
  }
}

export function listModerationActions(db: DatabaseSync, limit = 100): { id: number; target_type: string; target_id: number; action: string; actor_label: string | null; note: string | null; created_at: string }[] {
  return db.prepare("SELECT id, target_type, target_id, action, actor_label, note, created_at FROM moderation_actions ORDER BY id DESC LIMIT ?").all(limit) as unknown as { id: number; target_type: string; target_id: number; action: string; actor_label: string | null; note: string | null; created_at: string }[];
}

export function pendingReportCount(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM post_reports WHERE status = 'pending'").get() as { n: number }).n;
}

export interface CommentView {
  id: number;
  author_name: string;
  body: string;
  user_id: number | null;
  /** Set when the comment was posted by a signed-in account. */
  author_handle: string | null;
  status: string;
  created_at: string;
}

/** Recent comments for a target (published only unless admin). */
export function listComments(db: DatabaseSync, targetType: "team_post" | "project", targetId: number, includeHidden = false): CommentView[] {
  const sql = `SELECT c.id, c.author_name, c.body, c.user_id, u.handle AS author_handle, c.status, c.created_at
FROM post_comments c LEFT JOIN users u ON u.id = c.user_id
WHERE c.target_type = ? AND c.target_id = ?${includeHidden ? "" : " AND c.status = 'published'"}
ORDER BY c.id ASC`;
  return db.prepare(sql).all(targetType, targetId) as unknown as CommentView[];
}

/** A single comment (with author handle) — used to echo back a freshly created comment. */
export function getComment(db: DatabaseSync, id: number): CommentView | null {
  const row = db
    .prepare(
      `SELECT c.id, c.author_name, c.body, c.user_id, u.handle AS author_handle, c.status, c.created_at
FROM post_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    )
    .get(id) as unknown as CommentView | undefined;
  return row ?? null;
}

/** Comment counts for a set of targets (published only). */
export function commentCounts(db: DatabaseSync, targetType: "team_post" | "project", targetIds: number[]): Map<number, number> {
  const out = new Map<number, number>();
  const ids = targetIds.filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return out;
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(`SELECT target_id, COUNT(*) AS n FROM post_comments WHERE target_type = ? AND status = 'published' AND target_id IN (${placeholders}) GROUP BY target_id`)
    .all(targetType, ...ids) as unknown as { target_id: number; n: number }[];
  for (const r of rows) out.set(r.target_id, r.n);
  return out;
}

export function createComment(db: DatabaseSync, input: { targetType: "team_post" | "project"; targetId: number; authorName: string; body: string; userId?: number | null }): { ok: boolean; id?: number; error?: string; status?: number } {
  const exists = targetExists(db, input.targetType, input.targetId);
  if (!exists) return { ok: false, error: "目标不存在", status: 404 };
  // Hidden content (moderated team posts / projects) must not accept new comments.
  if (input.targetType === "team_post") {
    const st = (db.prepare("SELECT status FROM team_posts WHERE id = ?").get(input.targetId) as { status: string } | undefined)?.status;
    if (st === "hidden") return { ok: false, error: "该内容已被隐藏，无法评论", status: 403 };
  } else {
    const st = (db.prepare("SELECT status FROM projects WHERE id = ?").get(input.targetId) as { status: string } | undefined)?.status;
    if (st === "hidden") return { ok: false, error: "该内容已被隐藏，无法评论", status: 403 };
  }
  const body = input.body.trim();
  if (body.length < 2) return { ok: false, error: "评论至少 2 个字", status: 400 };
  if (body.length > 1000) return { ok: false, error: "评论不能超过 1000 字", status: 400 };
  const author = input.authorName.trim().slice(0, 40) || "匿名";
  const res = db.prepare("INSERT INTO post_comments (target_type, target_id, user_id, author_name, body, status, created_at) VALUES (?,?,?,?,?,'published',?)").run(input.targetType, input.targetId, input.userId ?? null, author, body, nowIso());
  return { ok: true, id: Number(res.lastInsertRowid), status: 201 };
}

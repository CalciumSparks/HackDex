/**
 * Community helpers: team-up board (team_posts) and project showcase (projects).
 *
 * Server-only module (uses node:crypto). Client components may import *types* from here
 * with `import type` — type-only imports are erased at build time.
 *
 * Ownership / moderation model (MVP):
 * - Team-up posts have no per-user token. They auto-expire after the event ends (default
 *   listings only return status='open' posts on live, not-yet-ended events). Admins can
 *   close / reopen / delete via /api/admin/teams (unauthenticated local admin model,
 *   consistent with /api/admin/merge and /api/admin/claims).
 * - Projects return an `owner_token` on creation; PATCH / DELETE require it.
 */
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";

export class CommunityError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "CommunityError";
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* View types                                                          */
/* ------------------------------------------------------------------ */

export interface TeamPostView {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  author_name: string;
  contact: string | null;
  role: string | null;
  skills: string | null;
  looking_for: string | null;
  message: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  user_id: number | null;
  report_count: number;
  /** Present when the post was made while signed in to an account. */
  author_handle?: string | null;
  author_display_name?: string | null;
}

export interface ProjectView {
  id: number;
  event_id: number | null;
  user_id: number | null;
  updated_at: string | null;
  report_count: number;
  featured: number;
  /** Present when the project was submitted while signed in to an account. */
  author_handle?: string | null;
  author_display_name?: string | null;
  /** Only populated when the linked event is live (active and not merged). */
  event_title: string | null;
  event_slug: string | null;
  title: string;
  team_name: string | null;
  members: string | null;
  summary: string | null;
  repo_url: string | null;
  demo_url: string | null;
  cover_image: string | null;
  tags: string[];
  contact: string | null;
  status: string;
  created_at: string;
}

export interface PickerEvent {
  id: number;
  slug: string;
  title: string;
  start_date: string | null;
}

export const TEAM_POST_MAX_OPEN_PER_EVENT = 20;
export const TEAM_POST_MAX_NAME = 40;
export const TEAM_POST_MAX_CONTACT = 120;
export const TEAM_POST_MAX_ROLE = 60;
export const TEAM_POST_MAX_SKILLS = 160;
export const TEAM_POST_MAX_LOOKING = 200;
export const TEAM_POST_MAX_MESSAGE = 1000;
export const PROJECT_MAX_TAGS = 10;
export const PROJECT_MAX_TAG_LEN = 24;

/* ------------------------------------------------------------------ */
/* Input sanitising                                                    */
/* ------------------------------------------------------------------ */

/** Remove control characters (keeping \n and \t) and normalise newlines. */
function stripCtl(v: string): string {
  return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

function asTrimmed(v: unknown): string {
  return typeof v === "string" ? stripCtl(v).trim() : "";
}

/** Optional bounded text → string or null. Rejects values over `max` instead of truncating. */
function optionalText(v: unknown, label: string, max: number): string | null {
  const s = asTrimmed(v);
  if (!s) return null;
  if (s.length > max) throw new CommunityError(400, `${label}不能超过 ${max} 个字符`);
  return s;
}

/** Optional plain-text contact (no angle brackets) ≤ max. */
function optionalContact(v: unknown, max = TEAM_POST_MAX_CONTACT): string | null {
  const s = asTrimmed(v);
  if (!s) return null;
  if (/[<>]/.test(s)) throw new CommunityError(400, "联系方式请填写纯文本（不要包含 < > 符号）");
  if (s.length > max) throw new CommunityError(400, `联系方式不能超过 ${max} 个字符`);
  return s;
}

function requiredTitle(v: unknown, label: string, min: number, max: number): string {
  const s = asTrimmed(v);
  if (s.length < min) throw new CommunityError(400, min <= 2 ? `${label}至少 ${min} 个字` : `${label}至少 ${min} 个字`);
  if (s.length > max) throw new CommunityError(400, `${label}不能超过 ${max} 个字符`);
  return s;
}

/** Validate an http(s) URL. Empty → null; invalid → 400. */
function httpUrlOrThrow(v: unknown, label: string, max = 500): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw new CommunityError(400, `${label}需为 http/https 地址`);
  const raw = stripCtl(v).trim();
  if (!raw) return null;
  if (raw.length > max) throw new CommunityError(400, `${label}过长（最多 ${max} 字符）`);
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new CommunityError(400, `${label}需为 http/https 地址`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new CommunityError(400, `${label}需为 http/https 地址`);
  return u.toString();
}

/** Normalise a tag list: array of strings, or a string split on commas / whitespace. */
export function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  let raw: string[];
  if (Array.isArray(value)) {
    raw = value.map((x) => {
      if (typeof x !== "string") throw new CommunityError(400, "标签格式不正确");
      return x;
    });
  } else if (typeof value === "string") {
    raw = value.split(/[\s,，、;；]+/);
  } else {
    throw new CommunityError(400, "标签格式不正确");
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const t = stripCtl(item).replace(/^#+/, "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!t) continue;
    if (t.length > PROJECT_MAX_TAG_LEN) throw new CommunityError(400, `单个标签不能超过 ${PROJECT_MAX_TAG_LEN} 个字符`);
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  if (out.length > PROJECT_MAX_TAGS) throw new CommunityError(400, `标签最多 ${PROJECT_MAX_TAGS} 个`);
  return out;
}

function tokenEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Team-up board                                                       */
/* ------------------------------------------------------------------ */

interface TeamPostRow {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  author_name: string;
  contact: string | null;
  role: string | null;
  skills: string | null;
  looking_for: string | null;
  message: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  user_id: number | null;
  report_count: number | null;
  author_handle: string | null;
  author_display_name: string | null;
}

export function teamPostView(row: TeamPostRow): TeamPostView {
  return {
    id: row.id,
    event_id: row.event_id,
    event_title: row.event_title,
    event_slug: row.event_slug,
    author_name: row.author_name,
    contact: row.contact ?? null,
    role: row.role ?? null,
    skills: row.skills ?? null,
    looking_for: row.looking_for ?? null,
    message: row.message ?? null,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at ?? null,
    user_id: row.user_id ?? null,
    report_count: row.report_count ?? 0,
    author_handle: row.author_handle ?? null,
    author_display_name: row.author_display_name ?? null,
  };
}

const TEAM_SELECT = `SELECT tp.id, tp.event_id, e.title AS event_title, e.slug AS event_slug,
       tp.author_name, tp.contact, tp.role, tp.skills, tp.looking_for, tp.message, tp.status, tp.created_at, tp.updated_at, tp.user_id, tp.report_count,
       u.handle AS author_handle, u.display_name AS author_display_name
FROM team_posts tp JOIN events e ON e.id = tp.event_id LEFT JOIN users u ON u.id = tp.user_id`;

/** "Live" = active, not merged, and not past its end date (fallback start date). */
const EVENT_NOT_ENDED_SQL = `(COALESCE(e.end_date, e.start_date) IS NULL OR COALESCE(e.end_date, e.start_date) >= date('now'))`;

export function clampLimit(limit: number | undefined, fallback: number, max = 300): number {
  const n = Number.isFinite(limit) ? Math.floor(limit as number) : fallback;
  return Math.max(1, Math.min(max, n));
}

export function listTeamPosts(
  db: DatabaseSync,
  opts: { eventId?: number | null; limit?: number; includeClosed?: boolean } = {},
): TeamPostView[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (!opts.includeClosed) {
    where.push("tp.status = 'open'", "e.is_active = 1", "e.merged_into IS NULL", EVENT_NOT_ENDED_SQL);
  }
  if (opts.eventId !== undefined && opts.eventId !== null) {
    where.push("tp.event_id = ?");
    params.push(opts.eventId);
  }
  const limit = clampLimit(opts.limit, 100);
  const sql = `${TEAM_SELECT}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY tp.created_at DESC, tp.id DESC LIMIT ?`;
  const rows = db.prepare(sql).all(...params, limit) as unknown as TeamPostRow[];
  return rows.map(teamPostView);
}

export function getTeamPost(db: DatabaseSync, id: number): TeamPostView | null {
  const row = db.prepare(`${TEAM_SELECT} WHERE tp.id = ?`).get(id) as unknown as TeamPostRow | undefined;
  return row ? teamPostView(row) : null;
}

export interface TeamPostInput {
  event_id?: number | string | null;
  author_name?: unknown;
  contact?: unknown;
  role?: unknown;
  skills?: unknown;
  looking_for?: unknown;
  message?: unknown;
  /** account id when posted while signed in (null for anonymous posts) */
  user_id?: number | null;
}

export interface TeamPostCreateResult {
  id: number;
  item: TeamPostView;
}

/**
 * Create a team-up post.
 * Rules: event must exist & be live & not ended; author_name 2–40; message or looking_for required;
 * contact optional plain text ≤120; 1 post per (event, author_name) per hour; ≤20 open posts per event.
 */
export function createTeamPost(db: DatabaseSync, input: TeamPostInput): TeamPostCreateResult {
  const eventId = Number(input.event_id);
  if (!Number.isInteger(eventId) || eventId <= 0) throw new CommunityError(400, "缺少有效的赛事编号");

  const authorName = requiredTitle(input.author_name, "昵称", 2, TEAM_POST_MAX_NAME);
  const contact = optionalContact(input.contact, TEAM_POST_MAX_CONTACT);
  const role = optionalText(input.role, "角色 / 我能提供", TEAM_POST_MAX_ROLE);
  const skills = optionalText(input.skills, "技能", TEAM_POST_MAX_SKILLS);
  const lookingFor = optionalText(input.looking_for, "想找的队友", TEAM_POST_MAX_LOOKING);
  const message = optionalText(input.message, "补充说明", TEAM_POST_MAX_MESSAGE);

  if (!lookingFor && !message) throw new CommunityError(400, "请填写「想找的队友」或「补充说明」至少一项");

  const ev = db.prepare("SELECT id, is_active, merged_into, start_date, end_date FROM events WHERE id = ?").get(eventId) as
    | { id: number; is_active: number; merged_into: number | null; start_date: string | null; end_date: string | null }
    | undefined;
  if (!ev) throw new CommunityError(404, "赛事不存在");
  if (!ev.is_active || ev.merged_into) throw new CommunityError(400, "该赛事已下线或已并入其他条目，无法发布组队帖");
  const endRef = ev.end_date ?? ev.start_date;
  if (endRef && endRef.slice(0, 10) < utcToday()) throw new CommunityError(400, "该赛事已结束，不再接受组队帖");

  // Anti-spam: one post per (event, author_name) per hour.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = db
    .prepare("SELECT id FROM team_posts WHERE event_id = ? AND lower(author_name) = lower(?) AND created_at > ?")
    .get(eventId, authorName, since) as { id: number } | undefined;
  if (recent) throw new CommunityError(429, "你在 1 小时内已经为该赛事发过一条组队帖，请稍后再发");

  // Capacity: at most 20 open posts per event.
  const openCount = (db.prepare("SELECT COUNT(*) AS n FROM team_posts WHERE event_id = ? AND status = 'open'").get(eventId) as { n: number }).n;
  if (openCount >= TEAM_POST_MAX_OPEN_PER_EVENT) throw new CommunityError(429, "这个赛事的组队帖暂时满了");

  const res = db
    .prepare(
      `INSERT INTO team_posts (event_id, author_name, contact, role, skills, looking_for, message, status, created_at, updated_at, user_id)
       VALUES (?,?,?,?,?,?,?,'open',?,?,?)`,
    )
    .run(eventId, authorName, contact, role, skills, lookingFor, message, nowIso(), nowIso(), input.user_id ?? null);

  const id = Number(res.lastInsertRowid);
  const item = getTeamPost(db, id);
  if (!item) throw new CommunityError(500, "组队帖创建失败");
  return { id, item };
}

/** Admin: close a post. Returns false when the id does not exist. */
export function closeTeamPost(db: DatabaseSync, id: number): boolean {
  return Number(db.prepare("UPDATE team_posts SET status = 'closed', updated_at = ? WHERE id = ?").run(nowIso(), id).changes) > 0;
}

/** Admin: reopen a closed post. Returns false when the id does not exist. */
export function reopenTeamPost(db: DatabaseSync, id: number): boolean {
  return Number(db.prepare("UPDATE team_posts SET status = 'open', updated_at = ? WHERE id = ?").run(nowIso(), id).changes) > 0;
}

/** Admin: delete a post. Returns false when the id does not exist. */
export function deleteTeamPost(db: DatabaseSync, id: number): boolean {
  return Number(db.prepare("DELETE FROM team_posts WHERE id = ?").run(id).changes) > 0;
}

export interface TeamPostPatch {
  role?: unknown;
  skills?: unknown;
  looking_for?: unknown;
  message?: unknown;
  contact?: unknown;
}

/**
 * Update the editable fields of a team-up post (owner / admin path — callers must authorise).
 * Same validation as createTeamPost; only provided (defined) fields are touched. Bumps updated_at.
 */
export function updateTeamPost(db: DatabaseSync, id: number, patch: TeamPostPatch): TeamPostView {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "组队帖不存在");
  const existing = db.prepare("SELECT id, looking_for, message FROM team_posts WHERE id = ?").get(id) as
    | { id: number; looking_for: string | null; message: string | null }
    | undefined;
  if (!existing) throw new CommunityError(404, "组队帖不存在");

  const sets: string[] = [];
  const params: (string | null)[] = [];
  const has = (k: keyof TeamPostPatch): boolean => Object.prototype.hasOwnProperty.call(patch, k) && patch[k] !== undefined;

  if (has("contact")) {
    sets.push("contact = ?");
    params.push(optionalContact(patch.contact, TEAM_POST_MAX_CONTACT));
  }
  if (has("role")) {
    sets.push("role = ?");
    params.push(optionalText(patch.role, "角色 / 我能提供", TEAM_POST_MAX_ROLE));
  }
  if (has("skills")) {
    sets.push("skills = ?");
    params.push(optionalText(patch.skills, "技能", TEAM_POST_MAX_SKILLS));
  }
  if (has("looking_for")) {
    sets.push("looking_for = ?");
    params.push(optionalText(patch.looking_for, "想找的队友", TEAM_POST_MAX_LOOKING));
  }
  if (has("message")) {
    sets.push("message = ?");
    params.push(optionalText(patch.message, "补充说明", TEAM_POST_MAX_MESSAGE));
  }
  if (sets.length === 0) throw new CommunityError(400, "没有可更新的字段");

  // Keep the "at least one of looking_for / message" invariant after the patch.
  const nextLooking = has("looking_for") ? optionalText(patch.looking_for, "想找的队友", TEAM_POST_MAX_LOOKING) : existing.looking_for;
  const nextMessage = has("message") ? optionalText(patch.message, "补充说明", TEAM_POST_MAX_MESSAGE) : existing.message;
  if (!nextLooking && !nextMessage) throw new CommunityError(400, "请填写「想找的队友」或「补充说明」至少一项");

  sets.push("updated_at = ?");
  params.push(nowIso());
  db.prepare(`UPDATE team_posts SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
  const item = getTeamPost(db, id);
  if (!item) throw new CommunityError(404, "组队帖不存在");
  return item;
}

/** Owner / admin: set a post's status (`open` or `closed`). */
export function setTeamPostStatus(db: DatabaseSync, id: number, status: "open" | "closed"): TeamPostView {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "组队帖不存在");
  if (status !== "open" && status !== "closed") throw new CommunityError(400, "状态只能是 open 或 closed");
  const res = db.prepare("UPDATE team_posts SET status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), id);
  if (Number(res.changes) === 0) throw new CommunityError(404, "组队帖不存在");
  const item = getTeamPost(db, id);
  if (!item) throw new CommunityError(404, "组队帖不存在");
  return item;
}

/** Events with open team-up posts (live, not ended), most posts first. */
export function eventsWithOpenTeamPosts(
  db: DatabaseSync,
  limit = 40,
): { id: number; slug: string; title: string; start_date: string | null; end_date: string | null; post_count: number }[] {
  const rows = db
    .prepare(
      `SELECT e.id, e.slug, e.title, e.start_date, e.end_date, COUNT(*) AS post_count
       FROM team_posts tp JOIN events e ON e.id = tp.event_id
       WHERE tp.status = 'open' AND e.is_active = 1 AND e.merged_into IS NULL AND ${EVENT_NOT_ENDED_SQL}
       GROUP BY e.id
       ORDER BY post_count DESC, (e.start_date IS NULL) ASC, e.start_date ASC, e.id ASC
       LIMIT ?`,
    )
    .all(clampLimit(limit, 40, 200))
    .map((r) => {
      const row = r as unknown as { id: number; slug: string; title: string; start_date: string | null; end_date: string | null; post_count: number };
      return { id: row.id, slug: row.slug, title: row.title, start_date: row.start_date, end_date: row.end_date, post_count: row.post_count };
    });
  return rows;
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

interface ProjectRow {
  id: number;
  event_id: number | null;
  event_title: string | null;
  event_slug: string | null;
  title: string;
  team_name: string | null;
  members: string | null;
  summary: string | null;
  repo_url: string | null;
  demo_url: string | null;
  cover_image: string | null;
  tags: string;
  contact: string | null;
  status: string;
  created_at: string;
  updated_at: string | null;
  user_id: number | null;
  report_count: number | null;
  featured: number | null;
  author_handle: string | null;
  author_display_name: string | null;
}

const PROJECT_SELECT = `SELECT p.id, p.event_id,
       CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.title END AS event_title,
       CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.slug END AS event_slug,
       p.title, p.team_name, p.members, p.summary, p.repo_url, p.demo_url, p.cover_image, p.tags, p.contact, p.status, p.created_at, p.updated_at, p.user_id, p.report_count, p.featured,
       u.handle AS author_handle, u.display_name AS author_display_name
FROM projects p LEFT JOIN events e ON e.id = p.event_id LEFT JOIN users u ON u.id = p.user_id`;

/** Parse tags JSON (never returns owner_token). */
export function projectView(row: ProjectRow): ProjectView {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags || "[]") as unknown;
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === "string");
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    event_id: row.event_id ?? null,
    user_id: row.user_id ?? null,
    updated_at: row.updated_at ?? null,
    report_count: row.report_count ?? 0,
    featured: row.featured ?? 0,
    author_handle: row.author_handle ?? null,
    author_display_name: row.author_display_name ?? null,
    event_title: row.event_title ?? null,
    event_slug: row.event_slug ?? null,
    title: row.title,
    team_name: row.team_name ?? null,
    members: row.members ?? null,
    summary: row.summary ?? null,
    repo_url: row.repo_url ?? null,
    demo_url: row.demo_url ?? null,
    cover_image: row.cover_image ?? null,
    tags,
    contact: row.contact ?? null,
    status: row.status,
    created_at: row.created_at,
  };
}

export function listProjects(
  db: DatabaseSync,
  opts: { eventId?: number | null; tag?: string | null; limit?: number; status?: string | null } = {},
): ProjectView[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const status = opts.status === undefined ? "published" : opts.status;
  if (status && status !== "all") {
    where.push("p.status = ?");
    params.push(status);
  }
  if (opts.eventId !== undefined && opts.eventId !== null) {
    where.push("p.event_id = ?");
    params.push(opts.eventId);
  }
  const tag = typeof opts.tag === "string" ? opts.tag.replace(/^#+/, "").trim().toLowerCase() : "";
  if (tag) {
    where.push(
      "EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(p.tags) THEN p.tags ELSE '[]' END) je WHERE lower(je.value) = ?)",
    );
    params.push(tag);
  }
  const limit = clampLimit(opts.limit, 60);
  const sql = `${PROJECT_SELECT}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`;
  const rows = db.prepare(sql).all(...params, limit) as unknown as ProjectRow[];
  return rows.map(projectView);
}

export function getProject(db: DatabaseSync, id: number): ProjectView | null {
  const row = db.prepare(`${PROJECT_SELECT} WHERE p.id = ?`).get(id) as unknown as ProjectRow | undefined;
  return row ? projectView(row) : null;
}

export interface ProjectInput {
  event_id?: number | string | null;
  title?: unknown;
  team_name?: unknown;
  members?: unknown;
  summary?: unknown;
  repo_url?: unknown;
  demo_url?: unknown;
  cover_image?: unknown;
  tags?: unknown;
  contact?: unknown;
  user_id?: number | null;
}

export interface ProjectPatch {
  title?: unknown;
  team_name?: unknown;
  members?: unknown;
  summary?: unknown;
  repo_url?: unknown;
  demo_url?: unknown;
  cover_image?: unknown;
  tags?: unknown;
}

function validateSummary(v: unknown): string | null {
  const s = asTrimmed(v);
  if (!s) return null;
  if (s.length < 10) throw new CommunityError(400, "项目简介至少 10 个字");
  if (s.length > 2000) throw new CommunityError(400, "项目简介不能超过 2000 个字符");
  return s;
}

function resolveEventId(db: DatabaseSync, v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(400, "关联的赛事编号无效");
  const ev = db.prepare("SELECT id, is_active, merged_into FROM events WHERE id = ?").get(id) as
    | { id: number; is_active: number; merged_into: number | null }
    | undefined;
  if (!ev) throw new CommunityError(400, "关联的赛事不存在");
  if (!ev.is_active || ev.merged_into) throw new CommunityError(400, "关联的赛事已下线或已并入其他条目");
  return id;
}

export interface ProjectCreateResult {
  id: number;
  owner_token: string;
  item: ProjectView;
}

/**
 * Create a project. Returns `{ id, owner_token, item }` — owner_token is the only credential
 * for later PATCH / DELETE, so it must be shown to the submitter once and never listed.
 */
export function createProject(db: DatabaseSync, input: ProjectInput): ProjectCreateResult {
  const title = requiredTitle(input.title, "项目名称", 2, 120);
  const teamName = optionalText(input.team_name, "团队名称", 80);
  const members = optionalText(input.members, "成员", 200);
  const summary = validateSummary(input.summary);
  const repoUrl = httpUrlOrThrow(input.repo_url, "代码仓库链接");
  const demoUrl = httpUrlOrThrow(input.demo_url, "Demo 链接");
  const coverImage = httpUrlOrThrow(input.cover_image, "封面图链接");
  const tags = normalizeTags(input.tags);
  const contact = optionalContact(input.contact, 120);
  const eventId = resolveEventId(db, input.event_id);

  const ownerToken = crypto.randomBytes(24).toString("base64url");
  const res = db
    .prepare(
      `INSERT INTO projects (event_id, title, team_name, members, summary, repo_url, demo_url, cover_image, tags, contact, owner_token, user_id, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'published',?,?)`,
    )
    .run(eventId, title, teamName, members, summary, repoUrl, demoUrl, coverImage, JSON.stringify(tags), contact, ownerToken, input.user_id ?? null, nowIso(), nowIso());

  const id = Number(res.lastInsertRowid);
  const item = getProject(db, id);
  if (!item) throw new CommunityError(500, "作品创建失败");
  return { id, owner_token: ownerToken, item };
}

function assertProjectOwner(db: DatabaseSync, id: number, ownerToken: unknown): void {
  const row = db.prepare("SELECT id, owner_token FROM projects WHERE id = ?").get(id) as
    | { id: number; owner_token: string | null }
    | undefined;
  if (!row) throw new CommunityError(404, "作品不存在");
  // The token is optional for legacy rows created without one; account owners pass their own token.
  if (row.owner_token && (typeof ownerToken !== "string" || !ownerToken || !tokenEquals(ownerToken, row.owner_token))) {
    throw new CommunityError(403, "owner_token 不正确");
  }
}

/** Update only the provided fields. Requires the owner_token returned on creation. */
export function updateProject(db: DatabaseSync, id: number, ownerToken: unknown, patch: ProjectPatch): ProjectView {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "作品不存在");
  assertProjectOwner(db, id, ownerToken);
  return applyProjectPatch(db, id, patch);
}

function applyProjectPatch(db: DatabaseSync, id: number, patch: ProjectPatch): ProjectView {
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  const has = (k: keyof ProjectPatch): boolean => Object.prototype.hasOwnProperty.call(patch, k) && patch[k] !== undefined;

  if (has("title")) {
    sets.push("title = ?");
    params.push(requiredTitle(patch.title, "项目名称", 2, 120));
  }
  if (has("team_name")) {
    sets.push("team_name = ?");
    params.push(optionalText(patch.team_name, "团队名称", 80));
  }
  if (has("members")) {
    sets.push("members = ?");
    params.push(optionalText(patch.members, "成员", 200));
  }
  if (has("summary")) {
    sets.push("summary = ?");
    params.push(validateSummary(patch.summary));
  }
  if (has("repo_url")) {
    sets.push("repo_url = ?");
    params.push(httpUrlOrThrow(patch.repo_url, "代码仓库链接"));
  }
  if (has("demo_url")) {
    sets.push("demo_url = ?");
    params.push(httpUrlOrThrow(patch.demo_url, "Demo 链接"));
  }
  if (has("cover_image")) {
    sets.push("cover_image = ?");
    params.push(httpUrlOrThrow(patch.cover_image, "封面图链接"));
  }
  if (has("tags")) {
    sets.push("tags = ?");
    params.push(JSON.stringify(normalizeTags(patch.tags)));
  }

  if (sets.length === 0) throw new CommunityError(400, "没有可更新的字段");
  sets.push("updated_at = ?");
  params.push(nowIso());
  db.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
  const item = getProject(db, id);
  if (!item) throw new CommunityError(404, "作品不存在");
  return item;
}

/** Delete a project. Requires the owner_token returned on creation. */
export function deleteProject(db: DatabaseSync, id: number, ownerToken: unknown): void {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "作品不存在");
  assertProjectOwner(db, id, ownerToken);
  db.prepare("DELETE FROM projects WHERE id = ?").run(id);
}

export interface ProjectOwnerAuth {
  /** signed-in account id (null when anonymous) */
  userId: number | null;
  isAdmin: boolean;
  /** legacy owner_token supplied by the caller, if any */
  ownerToken?: string | null;
}

/**
 * Ownership check for account owners / admins, with the legacy owner_token as fallback.
 * Admin can manage anything; a signed-in account can manage rows it owns (`user_id`);
 * legacy anonymous rows remain token-managed.
 */
function assertProjectManageable(db: DatabaseSync, id: number, auth: ProjectOwnerAuth): { owner_token: string | null; user_id: number | null } {
  const row = db.prepare("SELECT id, owner_token, user_id FROM projects WHERE id = ?").get(id) as
    | { id: number; owner_token: string | null; user_id: number | null }
    | undefined;
  if (!row) throw new CommunityError(404, "作品不存在");
  if (auth.isAdmin) return row;
  if (auth.userId !== null && row.user_id !== null && row.user_id === auth.userId) return row;
  if (typeof auth.ownerToken === "string" && auth.ownerToken) {
    if (row.owner_token && tokenEquals(auth.ownerToken, row.owner_token)) return row;
  }
  throw new CommunityError(403, "只有作者本人或管理员可以修改这个作品");
}

/** Update a project as its signed-in account owner or an admin (no owner_token needed). */
export function updateProjectAsOwner(db: DatabaseSync, id: number, auth: ProjectOwnerAuth, patch: ProjectPatch): ProjectView {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "作品不存在");
  assertProjectManageable(db, id, auth);
  return applyProjectPatch(db, id, patch);
}

/** Delete a project as its signed-in account owner or an admin (no owner_token needed). */
export function deleteProjectAsOwner(db: DatabaseSync, id: number, auth: ProjectOwnerAuth): void {
  if (!Number.isInteger(id) || id <= 0) throw new CommunityError(404, "作品不存在");
  assertProjectManageable(db, id, auth);
  db.prepare("DELETE FROM projects WHERE id = ?").run(id);
}

/** Whether `auth` may manage the project (owner account, admin, or matching owner_token). */
export function canManageProject(db: DatabaseSync, id: number, auth: ProjectOwnerAuth): boolean {
  if (!Number.isInteger(id) || id <= 0) return false;
  try {
    assertProjectManageable(db, id, auth);
    return true;
  } catch {
    return false;
  }
}

/** Account owners of a set of projects: project id → handle (for listings that need it). */
export function projectAuthorHandles(db: DatabaseSync, projects: Pick<ProjectView, "id" | "user_id">[]): Map<number, string> {
  return lookupHandles(db, projects.map((p) => ({ targetId: p.id, userId: p.user_id })));
}

/** Account authors of a set of team posts: post id → handle. */
export function teamPostAuthorHandles(db: DatabaseSync, posts: Pick<TeamPostView, "id" | "user_id">[]): Map<number, string> {
  return lookupHandles(db, posts.map((p) => ({ targetId: p.id, userId: p.user_id })));
}

function lookupHandles(db: DatabaseSync, rows: { targetId: number; userId: number | null }[]): Map<number, string> {
  const out = new Map<number, string>();
  const userIds = [...new Set(rows.map((r) => r.userId).filter((x): x is number => typeof x === "number" && x > 0))];
  if (userIds.length === 0) return out;
  const placeholders = userIds.map(() => "?").join(",");
  const handleById = new Map<number, string>();
  const users = db.prepare(`SELECT id, handle FROM users WHERE id IN (${placeholders})`).all(...userIds) as unknown as { id: number; handle: string }[];
  for (const u of users) handleById.set(u.id, u.handle);
  for (const r of rows) {
    if (r.userId !== null) {
      const h = handleById.get(r.userId);
      if (h) out.set(r.targetId, h);
    }
  }
  return out;
}

/** The raw owner_token for a project when the signed-in account owns it (for legacy token flows). */
export function getProjectOwnerToken(db: DatabaseSync, id: number, userId: number): string | null {
  const row = db.prepare("SELECT owner_token, user_id FROM projects WHERE id = ?").get(id) as { owner_token: string | null; user_id: number | null } | undefined;
  if (!row || row.user_id !== userId) return null;
  return row.owner_token;
}

/** Tag counts over published projects, most used first. */
export function listProjectTags(db: DatabaseSync, limit = 30): { tag: string; count: number }[] {
  const rows = db
    .prepare(
      `SELECT lower(je.value) AS tag, COUNT(*) AS count
       FROM projects p JOIN json_each(CASE WHEN json_valid(p.tags) THEN p.tags ELSE '[]' END) je
       WHERE p.status = 'published' AND trim(je.value) <> ''
       GROUP BY lower(je.value)
       ORDER BY count DESC, tag ASC
       LIMIT ?`,
    )
    .all(clampLimit(limit, 30, 100))
    .map((r) => {
      const row = r as unknown as { tag: string; count: number };
      return { tag: row.tag, count: row.count };
    });
  return rows;
}

/** Live events that have published projects, most projects first. */
export function eventsWithProjects(db: DatabaseSync, limit = 12): { slug: string; title: string; count: number }[] {
  return db
    .prepare(
      `SELECT e.slug, e.title, COUNT(*) AS count
       FROM projects p JOIN events e ON e.id = p.event_id
       WHERE p.status = 'published' AND e.is_active = 1 AND e.merged_into IS NULL
       GROUP BY e.id
       ORDER BY count DESC, (e.start_date IS NULL) ASC, e.start_date ASC
       LIMIT ?`,
    )
    .all(clampLimit(limit, 12, 100))
    .map((r) => {
      const row = r as unknown as { slug: string; title: string; count: number };
      return { slug: row.slug, title: row.title, count: row.count };
    });
}

/* ------------------------------------------------------------------ */
/* Event picker (shared by /teams and /projects forms)                 */
/* ------------------------------------------------------------------ */

/** Live / recently-ended events (within 7 days) for the picker: upcoming first, then undated, then recent. */
export function listLiveEventsForPicker(db: DatabaseSync, limit = 80): PickerEvent[] {
  return db
    .prepare(
      `SELECT id, slug, title, start_date FROM events
       WHERE is_active = 1 AND merged_into IS NULL
         AND (COALESCE(end_date, start_date) IS NULL OR COALESCE(end_date, start_date) >= date('now', '-7 day'))
       ORDER BY CASE WHEN start_date IS NOT NULL AND start_date >= date('now') THEN 0
                     WHEN start_date IS NULL AND (end_date IS NULL OR end_date >= date('now')) THEN 1
                     ELSE 2 END,
                start_date ASC, COALESCE(quality_score, 0) DESC, id ASC
       LIMIT ?`,
    )
    .all(clampLimit(limit, 80, 200))
    .map((r) => {
      const row = r as unknown as PickerEvent;
      return { id: row.id, slug: row.slug, title: row.title, start_date: row.start_date } as PickerEvent;
    });
}

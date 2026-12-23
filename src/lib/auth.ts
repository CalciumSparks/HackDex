import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";

/**
 * Account & session primitives for HackDex.
 *
 *  - Passwords are hashed with scrypt (N=16384, r=8, p=1) + a per-user random salt; comparison is
 *    constant-time. Requirements: at least 8 characters.
 *  - Sessions are opaque random bearer tokens stored HASHED (sha256) in `auth_sessions`; the raw
 *    token lives in an httpOnly cookie `hackdex_session` (SameSite=Lax, 30 days). Logging out or
 *    changing the password revokes the session server-side.
 *  - Roles: `user` (default) and `admin`. The first account created may claim admin by providing
 *    the `ADMIN_SETUP_TOKEN` env value (constant-time compared); afterwards admins promote others.
 *  - A user can also be banned for N days (`banned_until`); banned users cannot sign in or post.
 */

export const SESSION_COOKIE = "hackdex_session";
export const SESSION_DAYS = 30;
export const MIN_PASSWORD_LEN = 8;

export type UserRole = "user" | "admin";

export interface SessionUser {
  id: number;
  handle: string;
  display_name: string;
  role: UserRole;
  email: string | null;
  bio: string | null;
  city: string | null;
  skills: string | null;
  website: string | null;
  created_at: string;
  banned_until: string | null;
}

export interface UserRow extends SessionUser {
  token: string;
  password_salt: string | null;
  password_hash: string | null;
  last_seen_at: string | null;
}

// ---------------------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------------------

const SCRYPT_KEYLEN = 64;

function scrypt(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password.normalize("NFKC"), Buffer.from(saltHex, "hex"), SCRYPT_KEYLEN, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = scrypt(password, salt).toString("hex");
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string | null, hash: string | null): boolean {
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  let actual: Buffer;
  try {
    actual = scrypt(password, salt);
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

export const HANDLE_RE = /^[a-zA-Z0-9_]{3,20}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeHandle(h: string): string {
  return h.trim().toLowerCase();
}
export function normalizeEmail(e: string): string {
  return e.trim().toLowerCase();
}

export interface RegisterInput {
  handle?: unknown;
  email?: unknown;
  password?: unknown;
  display_name?: unknown;
  admin_setup_token?: unknown;
}

export interface AuthResult {
  ok: boolean;
  user?: SessionUser;
  token?: string; // raw session token (to be set as cookie)
  error?: string;
  status?: number;
}

function toSessionUser(u: UserRow): SessionUser {
  return { id: u.id, handle: u.handle, display_name: u.display_name, role: (u.role === "admin" ? "admin" : "user") as UserRole, email: u.email, bio: u.bio, city: u.city, skills: u.skills, website: u.website, created_at: u.created_at, banned_until: u.banned_until };
}

function isBanned(u: { banned_until: string | null }): boolean {
  return !!u.banned_until && Date.parse(u.banned_until) > Date.now();
}

// ---------------------------------------------------------------------------
// Registration / login / sessions
// ---------------------------------------------------------------------------

export function registerUser(db: DatabaseSync, raw: RegisterInput, req?: Request): AuthResult {
  const handle = normalizeHandle(typeof raw.handle === "string" ? raw.handle : "");
  const email = normalizeEmail(typeof raw.email === "string" ? raw.email : "");
  const password = typeof raw.password === "string" ? raw.password : "";
  const displayName = (typeof raw.display_name === "string" ? raw.display_name.trim() : "").slice(0, 40) || handle;

  if (!HANDLE_RE.test(handle)) return { ok: false, status: 400, error: "用户名需为 3–20 位字母、数字或下划线" };
  if (!EMAIL_RE.test(email) || email.length > 120) return { ok: false, status: 400, error: "邮箱格式不正确" };
  if (password.length < MIN_PASSWORD_LEN) return { ok: false, status: 400, error: `密码至少 ${MIN_PASSWORD_LEN} 位` };

  const existsHandle = db.prepare("SELECT id FROM users WHERE lower(handle) = ?").get(handle) as { id: number } | undefined;
  if (existsHandle) return { ok: false, status: 409, error: "这个用户名已被占用" };
  const existsEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(email) as { id: number } | undefined;
  if (existsEmail) return { ok: false, status: 409, error: "这个邮箱已注册" };

  // Admin bootstrap: first account can become admin by presenting ADMIN_SETUP_TOKEN.
  let role: UserRole = "user";
  const setupEnv = process.env.ADMIN_SETUP_TOKEN;
  const presented = typeof raw.admin_setup_token === "string" ? raw.admin_setup_token.trim() : "";
  if (setupEnv && presented && timingSafeEqualStr(presented, setupEnv)) {
    const adminCount = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
    if (adminCount === 0) role = "admin";
  }

  const { salt, hash } = hashPassword(password);
  const now = nowIso();
  const token = crypto.randomBytes(24).toString("base64url");
  const res = db
    .prepare("INSERT INTO users (handle, display_name, email, token, role, password_salt, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(handle, displayName, email, token, role, salt, hash, now);
  const id = Number(res.lastInsertRowid);
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserRow;
  const session = createSession(db, id, req);
  return { ok: true, user: toSessionUser(row), token: session.token };
}

export function authenticateUser(db: DatabaseSync, handleOrEmail: unknown, password: unknown, req?: Request): AuthResult {
  const ident = typeof handleOrEmail === "string" ? handleOrEmail.trim().toLowerCase() : "";
  const pw = typeof password === "string" ? password : "";
  if (!ident || !pw) return { ok: false, status: 400, error: "请输入用户名 / 邮箱和密码" };
  const row = db.prepare("SELECT * FROM users WHERE lower(handle) = ? OR lower(email) = ?").get(ident, ident) as unknown as UserRow | undefined;
  // Always run scrypt so response timing does not reveal whether the account exists.
  if (!row || !row.password_hash) {
    scrypt(pw, "00".repeat(16));
    return { ok: false, status: 401, error: "用户名或密码不正确" };
  }
  if (!verifyPassword(pw, row.password_salt, row.password_hash)) return { ok: false, status: 401, error: "用户名或密码不正确" };
  if (isBanned(row)) return { ok: false, status: 403, error: "该账号已被暂停使用，如有疑问请联系管理员" };
  const session = createSession(db, row.id, req);
  db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(nowIso(), row.id);
  return { ok: true, user: toSessionUser(row), token: session.token };
}

export function createSession(db: DatabaseSync, userId: number, req?: Request): { token: string; expiresAt: string } {
  const raw = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256(raw);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare("INSERT INTO auth_sessions (token_hash, user_id, user_agent, ip, created_at, expires_at) VALUES (?,?,?,?,?,?)").run(
    tokenHash,
    userId,
    req?.headers.get("user-agent")?.slice(0, 200) ?? null,
    req ? clientIpOf(req) : null,
    now.toISOString(),
    expires.toISOString(),
  );
  return { token: raw, expiresAt: expires.toISOString() };
}

function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function clientIpOf(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.slice(0, 64);
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return req.headers.get("x-real-ip")?.slice(0, 64) ?? "unknown";
}

/** Resolve the signed-in user from the raw session token (validates expiry + revocation). */
export function userForSessionToken(db: DatabaseSync, rawToken: string | null | undefined): SessionUser | null {
  if (!rawToken || rawToken.length < 20 || rawToken.length > 120) return null;
  const hash = sha256(rawToken);
  const s = db.prepare("SELECT id, user_id, expires_at, revoked_at FROM auth_sessions WHERE token_hash = ?").get(hash) as { id: number; user_id: number; expires_at: string; revoked_at: string | null } | undefined;
  if (!s || s.revoked_at || Date.parse(s.expires_at) < Date.now()) return null;
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(s.user_id) as unknown as UserRow | undefined;
  if (!u || isBanned(u)) return null;
  return toSessionUser(u);
}

export function revokeSession(db: DatabaseSync, rawToken: string): boolean {
  const res = db.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").run(nowIso(), sha256(rawToken));
  return res.changes > 0;
}

export function revokeAllSessions(db: DatabaseSync, userId: number): void {
  db.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(nowIso(), userId);
}

/** Read the session cookie out of a Next.js `cookie` header or global `document.cookie`-style string. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

/** Resolve the session user from a Request (Authorization: Bearer first, then cookie). */
export function userFromRequest(db: DatabaseSync, req: Request): SessionUser | null {
  const auth = req.headers.get("authorization");
  if (auth && /^Bearer\s+/i.test(auth)) {
    const u = userForSessionToken(db, auth.replace(/^Bearer\s+/i, "").trim());
    if (u) return u;
  }
  return userForSessionToken(db, readCookie(req.headers.get("cookie"), SESSION_COOKIE));
}

export function isAdmin(u: SessionUser | null | undefined): boolean {
  return !!u && u.role === "admin";
}

/** Update own profile fields (whitelisted). */
export function updateProfile(db: DatabaseSync, userId: number, patch: Record<string, unknown>): { ok: boolean; error?: string; user?: SessionUser } {
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if ("display_name" in patch) {
    const v = str(patch.display_name, 40);
    if (v.length < 1) return { ok: false, error: "昵称不能为空" };
    sets.push("display_name = ?");
    vals.push(v);
  }
  if ("bio" in patch) { sets.push("bio = ?"); vals.push(str(patch.bio, 400) || null); }
  if ("city" in patch) { sets.push("city = ?"); vals.push(str(patch.city, 40) || null); }
  if ("skills" in patch) { sets.push("skills = ?"); vals.push(str(patch.skills, 200) || null); }
  if ("website" in patch) {
    const v = str(patch.website, 200);
    if (v && !/^https?:\/\/\S+$/i.test(v)) return { ok: false, error: "个人主页需为 http/https 链接" };
    sets.push("website = ?");
    vals.push(v || null);
  }
  if (sets.length === 0) return { ok: false, error: "没有可更新的字段" };
  db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...vals, userId);
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as unknown as UserRow;
  return { ok: true, user: toSessionUser(row) };
}

export function changePassword(db: DatabaseSync, userId: number, current: unknown, next: unknown): { ok: boolean; error?: string; status?: number } {
  const row = db.prepare("SELECT password_salt, password_hash FROM users WHERE id = ?").get(userId) as { password_salt: string | null; password_hash: string | null } | undefined;
  if (!row) return { ok: false, status: 404, error: "用户不存在" };
  if (typeof current !== "string" || typeof next !== "string") return { ok: false, status: 400, error: "参数不完整" };
  if (!verifyPassword(current, row.password_salt, row.password_hash)) return { ok: false, status: 403, error: "当前密码不正确" };
  if (next.length < MIN_PASSWORD_LEN) return { ok: false, status: 400, error: `新密码至少 ${MIN_PASSWORD_LEN} 位` };
  const { salt, hash } = hashPassword(next);
  db.prepare("UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?").run(salt, hash, userId);
  return { ok: true };
}

export function publicUserView(u: SessionUser): Omit<SessionUser, "email"> & { email?: string } {
  // Emails are private by default; only exposed to the owner / admins.
  const { email: _e, ...rest } = u;
  return rest;
}

export { toSessionUser };

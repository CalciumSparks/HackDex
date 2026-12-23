import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { openDb, getDb } from "../src/lib/db";
import {
  registerUser,
  authenticateUser,
  userForSessionToken,
  revokeSession,
  revokeAllSessions,
  readCookie,
  userFromRequest,
  updateProfile,
  changePassword,
  isAdmin,
  publicUserView,
  SESSION_COOKIE,
  normalizeHandle,
  normalizeEmail,
  verifyPassword,
} from "../src/lib/auth";
import { notifyUser } from "../src/lib/audit";
import { sessionCookieOptions } from "../src/lib/session";

const TMP = path.join(process.cwd(), "data", `test-auth-${process.pid}-${Date.now()}.db`);
process.env.HACKDEX_DB = TMP;

const db = openDb();

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
  const g = globalThis as { __hackdexDb?: { db: { close: () => void } } };
  try {
    g.__hackdexDb?.db.close();
  } catch {
    /* ignore */
  }
  g.__hackdexDb = undefined;
  for (const f of [TMP, `${TMP}-wal`, `${TMP}-shm`]) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      /* ignore */
    }
  }
});

const IP = (n: number) => `198.51.100.${n}`;

// ---------------------------------------------------------------------------
// Library: register / validation / duplicates
// ---------------------------------------------------------------------------

test("registerUser: validation for handle, email and password", () => {
  const badHandle = registerUser(db, { handle: "ab", email: "a@example.com", password: "password123" });
  assert.equal(badHandle.ok, false);
  assert.equal(badHandle.status, 400);
  assert.match(badHandle.error ?? "", /用户名/);

  const badChars = registerUser(db, { handle: "bad handle!", email: "a@example.com", password: "password123" });
  assert.equal(badChars.status, 400);

  const badEmail = registerUser(db, { handle: "alice_1", email: "not-an-email", password: "password123" });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.status, 400);
  assert.match(badEmail.error ?? "", /邮箱/);

  const shortPw = registerUser(db, { handle: "alice_1", email: "alice@example.com", password: "short" });
  assert.equal(shortPw.ok, false);
  assert.equal(shortPw.status, 400);
  assert.match(shortPw.error ?? "", /密码/);

  // Nothing was inserted by the failed attempts.
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n, 0);

  assert.equal(normalizeHandle("  Alice_1 "), "alice_1");
  assert.equal(normalizeEmail("  Alice@Example.COM "), "alice@example.com");
});

test("registerUser: creates account, hashes password, issues session; duplicates rejected", () => {
  const res = registerUser(db, { handle: "Alice_1", email: "Alice@Example.com", password: "password123", display_name: "爱丽丝" }, new Request("http://localhost/", { headers: { "x-forwarded-for": "203.0.113.9", "user-agent": "node-test" } }));
  assert.equal(res.ok, true, res.error);
  assert.ok(res.user);
  assert.ok(res.token);
  assert.equal(res.user!.handle, "alice_1");
  assert.equal(res.user!.display_name, "爱丽丝");
  assert.equal(res.user!.role, "user");
  assert.equal(res.user!.email, "alice@example.com");
  // Session user never exposes secrets.
  assert.ok(!("password_hash" in res.user!));
  assert.ok(!("password_salt" in res.user!));
  assert.ok(!("token" in res.user!));

  const row = db.prepare("SELECT password_salt, password_hash, token FROM users WHERE id = ?").get(res.user!.id) as { password_salt: string; password_hash: string; token: string };
  assert.ok(row.password_salt.length >= 16);
  assert.ok(row.password_hash.length >= 32);
  assert.notEqual(row.password_hash, "password123");
  assert.equal(verifyPassword("password123", row.password_salt, row.password_hash), true);
  assert.equal(verifyPassword("wrong-pass", row.password_salt, row.password_hash), false);

  // Session token stored hashed, not raw.
  const s = db.prepare("SELECT token_hash FROM auth_sessions").get() as { token_hash: string };
  assert.notEqual(s.token_hash, res.token);
  assert.equal(s.token_hash.length, 64);

  // Duplicate handle (case-insensitive) & duplicate email.
  const dupHandle = registerUser(db, { handle: "alice_1", email: "other@example.com", password: "password123" });
  assert.equal(dupHandle.ok, false);
  assert.equal(dupHandle.status, 409);
  assert.match(dupHandle.error ?? "", /用户名/);
  const dupEmail = registerUser(db, { handle: "bob_1", email: "ALICE@example.com", password: "password123" });
  assert.equal(dupEmail.ok, false);
  assert.equal(dupEmail.status, 409);
  assert.match(dupEmail.error ?? "", /邮箱/);
});

test("admin bootstrap via ADMIN_SETUP_TOKEN only works once", () => {
  const prev = process.env.ADMIN_SETUP_TOKEN;
  process.env.ADMIN_SETUP_TOKEN = "setup-secret-123";
  try {
    const first = registerUser(db, { handle: "root_admin", email: "root@example.com", password: "password123", admin_setup_token: "wrong" });
    assert.equal(first.ok, true);
    assert.equal(first.user!.role, "user", "wrong token must not grant admin");

    const promoted = registerUser(db, { handle: "admin_1", email: "admin1@example.com", password: "password123", admin_setup_token: "setup-secret-123" });
    assert.equal(promoted.ok, true);
    assert.equal(promoted.user!.role, "admin");
    assert.equal(isAdmin(promoted.user!), true);
    assert.equal(isAdmin(first.user!), false);

    const second = registerUser(db, { handle: "admin_2", email: "admin2@example.com", password: "password123", admin_setup_token: "setup-secret-123" });
    assert.equal(second.ok, true);
    assert.equal(second.user!.role, "user", "second admin claim must fail once an admin exists");

    // No env → token ignored.
    delete process.env.ADMIN_SETUP_TOKEN;
    const noEnv = registerUser(db, { handle: "admin_3", email: "admin3@example.com", password: "password123", admin_setup_token: "setup-secret-123" });
    assert.equal(noEnv.user!.role, "user");
  } finally {
    if (prev === undefined) delete process.env.ADMIN_SETUP_TOKEN;
    else process.env.ADMIN_SETUP_TOKEN = prev;
  }
});

// ---------------------------------------------------------------------------
// Library: login, sessions, ban
// ---------------------------------------------------------------------------

test("authenticateUser: handle or email, wrong password, banned user", () => {
  const reg = registerUser(db, { handle: "carol_1", email: "carol@example.com", password: "password123" });
  assert.equal(reg.ok, true);

  const byHandle = authenticateUser(db, "carol_1", "password123");
  assert.equal(byHandle.ok, true);
  assert.ok(byHandle.token);
  assert.equal(byHandle.user!.handle, "carol_1");

  const byEmail = authenticateUser(db, "CAROL@example.com", "password123");
  assert.equal(byEmail.ok, true);
  assert.ok(byEmail.token);
  assert.notEqual(byEmail.token, byHandle.token, "each login gets its own session");

  const wrong = authenticateUser(db, "carol_1", "nope-nope-nope");
  assert.equal(wrong.ok, false);
  assert.equal(wrong.status, 401);

  const unknown = authenticateUser(db, "ghost_404", "password123");
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 401);
  assert.equal(unknown.error, wrong.error, "same error for unknown user and wrong password");

  const missing = authenticateUser(db, "", "");
  assert.equal(missing.status, 400);

  // Session verification.
  assert.equal(userForSessionToken(db, byHandle.token)?.handle, "carol_1");
  assert.equal(userForSessionToken(db, "not-a-real-token"), null);
  assert.equal(userForSessionToken(db, null), null);

  // userFromRequest: cookie first, then bearer.
  const viaCookie = userFromRequest(db, new Request("http://localhost/", { headers: { cookie: `${SESSION_COOKIE}=${byHandle.token}` } }));
  assert.equal(viaCookie?.id, reg.user!.id);
  const viaBearer = userFromRequest(db, new Request("http://localhost/", { headers: { authorization: `Bearer ${byEmail.token}` } }));
  assert.equal(viaBearer?.id, reg.user!.id);
  assert.equal(readCookie(`a=1; ${SESSION_COOKIE}=xyz; b=2`, SESSION_COOKIE), "xyz");

  // Revoke one session: only that token dies.
  assert.equal(revokeSession(db, byHandle.token), true);
  assert.equal(revokeSession(db, byHandle.token), false, "revoking twice is a no-op");
  assert.equal(userForSessionToken(db, byHandle.token), null);
  assert.equal(userForSessionToken(db, byEmail.token)?.id, reg.user!.id);

  // Ban: cannot login and existing session no longer resolves.
  db.prepare("UPDATE users SET banned_until = ? WHERE id = ?").run(new Date(Date.now() + 86_400_000).toISOString(), reg.user!.id);
  const banned = authenticateUser(db, "carol_1", "password123");
  assert.equal(banned.ok, false);
  assert.equal(banned.status, 403);
  assert.equal(userForSessionToken(db, byEmail.token), null);
  db.prepare("UPDATE users SET banned_until = NULL WHERE id = ?").run(reg.user!.id);
  assert.equal(userForSessionToken(db, byEmail.token)?.id, reg.user!.id);

  // Expired session does not resolve.
  const emailHash = crypto.createHash("sha256").update(byEmail.token!).digest("hex");
  db.prepare("UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?").run(new Date(Date.now() - 1000).toISOString(), emailHash);
  assert.equal(userForSessionToken(db, byEmail.token), null);
  // revokeAllSessions sweeps every live session.
  const extra = authenticateUser(db, "carol_1", "password123");
  assert.ok(extra.token);
  revokeAllSessions(db, reg.user!.id);
  assert.equal(userForSessionToken(db, extra.token), null);
});

// ---------------------------------------------------------------------------
// Library: profile + password
// ---------------------------------------------------------------------------

test("updateProfile and changePassword", () => {
  const reg = registerUser(db, { handle: "dave_1", email: "dave@example.com", password: "password123" });
  const id = reg.user!.id;

  const upd = updateProfile(db, id, { display_name: "  Dave  ", city: "上海", bio: "做 AI Agent", skills: "TypeScript, Rust", website: "https://github.com/dave" });
  assert.equal(upd.ok, true, upd.error);
  assert.equal(upd.user!.display_name, "Dave");
  assert.equal(upd.user!.city, "上海");
  assert.equal(upd.user!.bio, "做 AI Agent");
  assert.equal(upd.user!.skills, "TypeScript, Rust");
  assert.equal(upd.user!.website, "https://github.com/dave");

  // Empty bio clears to null; bad website rejected; empty display_name rejected; no fields rejected.
  const cleared = updateProfile(db, id, { bio: "" });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.user!.bio, null);
  assert.equal(updateProfile(db, id, { website: "javascript:alert(1)" }).ok, false);
  assert.equal(updateProfile(db, id, { display_name: "   " }).ok, false);
  assert.equal(updateProfile(db, id, {}).ok, false);

  // publicUserView hides email.
  const pub = publicUserView(upd.user!);
  assert.ok(!("email" in pub));

  // changePassword: wrong current → 403; too short → 400; success → new hash.
  const wrong = changePassword(db, id, "not-current", "newpassword123");
  assert.equal(wrong.ok, false);
  assert.equal(wrong.status, 403);
  const short = changePassword(db, id, "password123", "short");
  assert.equal(short.ok, false);
  assert.equal(short.status, 400);
  const ok = changePassword(db, id, "password123", "newpassword123");
  assert.equal(ok.ok, true);
  assert.equal(authenticateUser(db, "dave_1", "password123").ok, false);
  const relogin = authenticateUser(db, "dave_1", "newpassword123");
  assert.equal(relogin.ok, true);

  // Session cookie options.
  const opts = sessionCookieOptions();
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.sameSite, "lax");
  assert.equal(opts.path, "/");
  assert.equal(opts.maxAge, 30 * 86_400);
  assert.equal(opts.secure, process.env.NODE_ENV === "production");
});

// ---------------------------------------------------------------------------
// Route handlers (invoked directly with Request objects)
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

async function jsonRes(res: Response): Promise<Json> {
  return (await res.json()) as Json;
}

function reqJson(url: string, method: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("routes: register → me → logout lifecycle with cookie", async () => {
  const register = await import("../src/app/api/auth/register/route");
  const me = await import("../src/app/api/auth/me/route");
  const logout = await import("../src/app/api/auth/logout/route");

  const res = await register.POST(reqJson("/api/auth/register", "POST", { handle: "route_user", email: "route@example.com", password: "password123", display_name: "路由用户" }, { "x-forwarded-for": IP(10) }));
  assert.equal(res.status, 201);
  const body = await jsonRes(res);
  assert.equal(body.ok, true);
  assert.equal((body.user as Json).handle, "route_user");
  const token = res.cookies.get(SESSION_COOKIE)?.value;
  assert.ok(token, "register sets the session cookie");
  const setCookie = res.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=lax/i);
  assert.match(setCookie, /Path=\//i);

  const cookie = `${SESSION_COOKIE}=${token}`;
  const meRes = await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie } }));
  assert.equal(meRes.status, 200);
  const meBody = await jsonRes(meRes);
  assert.equal((meBody.user as Json).handle, "route_user");
  assert.ok(!JSON.stringify(meBody).includes("password"));

  // Anonymous /api/auth/me → { ok: true, user: null }.
  const anon = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me")));
  assert.equal(anon.ok, true);
  assert.equal(anon.user, null);

  // PATCH profile requires auth; with cookie updates and returns user.
  const unauthPatch = await me.PATCH(reqJson("/api/auth/me", "PATCH", { city: "北京" }));
  assert.equal(unauthPatch.status, 401);
  const patched = await me.PATCH(reqJson("/api/auth/me", "PATCH", { city: "北京", bio: "hi" }, { cookie }));
  assert.equal(patched.status, 200);
  const patchedBody = await jsonRes(patched);
  assert.equal((patchedBody.user as Json).city, "北京");

  // Bad JSON.
  const badJson = await me.PATCH(new Request("http://localhost/api/auth/me", { method: "PATCH", headers: { cookie }, body: "{oops" }));
  assert.equal(badJson.status, 400);

  // Logout revokes the session and clears the cookie.
  const out = await logout.POST(new Request("http://localhost/api/auth/logout", { method: "POST", headers: { cookie } }));
  assert.equal(out.status, 200);
  assert.equal((await jsonRes(out)).ok, true);
  const cleared = out.headers.get("set-cookie") ?? "";
  assert.match(cleared, /hackdex_session=;/);
  const afterOut = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie } })));
  assert.equal(afterOut.user, null);

  // Logout is idempotent.
  const out2 = await logout.POST(new Request("http://localhost/api/auth/logout", { method: "POST" }));
  assert.equal(out2.status, 200);

  // Authorization: Bearer also works and is revoked by logout.
  const login = await import("../src/app/api/auth/login/route");
  const loginRes = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "route_user", password: "password123" }, { "x-forwarded-for": IP(11) }));
  assert.equal(loginRes.status, 200);
  const loginToken = loginRes.cookies.get(SESSION_COOKIE)?.value as string;
  assert.ok(loginToken);
  const bearerMe = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { authorization: `Bearer ${loginToken}` } })));
  assert.equal((bearerMe.user as Json).handle, "route_user");
  await logout.POST(new Request("http://localhost/api/auth/logout", { method: "POST", headers: { authorization: `Bearer ${loginToken}` } }));
  const revoked = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { authorization: `Bearer ${loginToken}` } })));
  assert.equal(revoked.user, null);
});

test("routes: login errors, identifier=email, failure rate limit (10/15min) and register limit (5/h)", async () => {
  const register = await import("../src/app/api/auth/register/route");
  const login = await import("../src/app/api/auth/login/route");

  const created = await register.POST(reqJson("/api/auth/register", "POST", { handle: "login_user", email: "login@example.com", password: "password123" }, { "x-forwarded-for": IP(20) }));
  assert.equal(created.status, 201);

  // Login with email.
  const byEmail = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "LOGIN@example.com", password: "password123" }, { "x-forwarded-for": IP(21) }));
  assert.equal(byEmail.status, 200);
  assert.equal(((await jsonRes(byEmail)).user as Json).handle, "login_user");

  // Wrong password → 401 (distinct IPs so we don't trip the limiter yet).
  for (let i = 0; i < 3; i++) {
    const r = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "login_user", password: "wrong-password" }, { "x-forwarded-for": IP(30 + i) }));
    assert.equal(r.status, 401);
    assert.equal((await jsonRes(r)).ok, false);
  }

  // Missing fields → 400.
  const missing = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "", password: "" }, { "x-forwarded-for": IP(40) }));
  assert.equal(missing.status, 400);

  // Exhaust the per-identifier failure budget (3 already used from above IPs).
  let locked: Response | null = null;
  for (let i = 0; i < 10; i++) {
    const r = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "login_user", password: "wrong-password" }, { "x-forwarded-for": IP(50 + i) }));
    if (r.status === 429) {
      locked = r;
      break;
    }
    assert.equal(r.status, 401);
  }
  assert.ok(locked, "10 failures across IPs must lock the identifier");
  assert.ok(Number(locked!.headers.get("retry-after")) > 0);
  assert.equal((await jsonRes(locked!)).ok, false);

  // Even the correct password is rejected while locked (per-identifier, fresh IP).
  const stillLocked = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "login_user", password: "password123" }, { "x-forwarded-for": IP(70) }));
  assert.equal(stillLocked.status, 429);

  // Registration limit: 5 per IP per hour.
  for (let i = 0; i < 5; i++) {
    const r = await register.POST(reqJson("/api/auth/register", "POST", { handle: `bulk_${i}`, email: `bulk${i}@example.com`, password: "password123" }, { "x-forwarded-for": IP(80) }));
    assert.equal(r.status, 201, `registration ${i} should pass`);
  }
  const sixth = await register.POST(reqJson("/api/auth/register", "POST", { handle: "bulk_6", email: "bulk6@example.com", password: "password123" }, { "x-forwarded-for": IP(80) }));
  assert.equal(sixth.status, 429);
  assert.ok(Number(sixth.headers.get("retry-after")) > 0);

  // Bad JSON body → 400 (not counted against limit since parsing fails first).
  const bad = await register.POST(new Request("http://localhost/api/auth/register", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": IP(81) }, body: "{nope" }));
  assert.equal(bad.status, 400);
});

test("routes: password change revokes other sessions and re-issues current cookie", async () => {
  const register = await import("../src/app/api/auth/register/route");
  const login = await import("../src/app/api/auth/login/route");
  const password = await import("../src/app/api/auth/password/route");
  const me = await import("../src/app/api/auth/me/route");

  const reg = await register.POST(reqJson("/api/auth/register", "POST", { handle: "pw_user", email: "pw@example.com", password: "password123" }, { "x-forwarded-for": IP(90) }));
  assert.equal(reg.status, 201);
  const oldCookieToken = reg.cookies.get(SESSION_COOKIE)?.value as string;
  // Second (other-device) session.
  const other = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "pw_user", password: "password123" }, { "x-forwarded-for": IP(91) }));
  const otherToken = other.cookies.get(SESSION_COOKIE)?.value as string;

  // Unauthenticated → 401; wrong current → 403; too short → 400.
  assert.equal((await password.POST(reqJson("/api/auth/password", "POST", { current: "password123", next: "newpassword123" }))).status, 401);
  const cookie = `${SESSION_COOKIE}=${oldCookieToken}`;
  assert.equal((await password.POST(reqJson("/api/auth/password", "POST", { current: "bad-current", next: "newpassword123" }, { cookie }))).status, 403);
  assert.equal((await password.POST(reqJson("/api/auth/password", "POST", { current: "password123", next: "short" }, { cookie }))).status, 400);

  // Success: 200, new cookie, old + other tokens revoked.
  const ok = await password.POST(reqJson("/api/auth/password", "POST", { current: "password123", next: "newpassword123" }, { cookie }));
  assert.equal(ok.status, 200);
  const newToken = ok.cookies.get(SESSION_COOKIE)?.value as string;
  assert.ok(newToken && newToken !== oldCookieToken);
  assert.equal((await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie } })))).user, null);
  assert.equal((await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie: `${SESSION_COOKIE}=${otherToken}` } })))).user, null);
  const current = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie: `${SESSION_COOKIE}=${newToken}` } })));
  assert.equal((current.user as Json).handle, "pw_user");

  // New password works, old does not.
  assert.equal((await login.POST(reqJson("/api/auth/login", "POST", { identifier: "pw_user", password: "password123" }, { "x-forwarded-for": IP(92) }))).status, 401);
  assert.equal((await login.POST(reqJson("/api/auth/login", "POST", { identifier: "pw_user", password: "newpassword123" }, { "x-forwarded-for": IP(93) }))).status, 200);
});

test("routes: notifications list / mark read / mark all + public profile hides email", async () => {
  const register = await import("../src/app/api/auth/register/route");
  const notifications = await import("../src/app/api/notifications/route");
  const userProfile = await import("../src/app/api/users/[handle]/route");

  const reg = await register.POST(reqJson("/api/auth/register", "POST", { handle: "notify_user", email: "secret@example.com", password: "password123", display_name: "通知用户" }, { "x-forwarded-for": IP(100) }));
  const uid = ((await jsonRes(reg)).user as Json).id as number;
  const cookie = `${SESSION_COOKIE}=${reg.cookies.get(SESSION_COOKIE)?.value as string}`;

  // Notifications require auth.
  assert.equal((await notifications.GET(new Request("http://localhost/api/notifications"))).status, 401);
  assert.equal((await notifications.POST(reqJson("/api/notifications", "POST", { action: "read_all" }))).status, 401);

  notifyUser(db, uid, "moderation", "你的组队帖已通过审核", "可以在组队页查看", "/account");
  notifyUser(db, uid, "system", "欢迎使用 HackDex", null, "/account");
  const otherUser = (db.prepare("SELECT id FROM users WHERE handle = 'route_user'").get() as { id: number }).id;
  notifyUser(db, otherUser, "system", "不该被看到", null, null);

  const listRes = await notifications.GET(new Request("http://localhost/api/notifications", { headers: { cookie } }));
  assert.equal(listRes.status, 200);
  const list = await jsonRes(listRes);
  assert.equal(list.ok, true);
  assert.equal(list.unread, 2);
  const items = list.items as Json[];
  assert.equal(items.length, 2);
  assert.ok(items.every((n) => n.title !== "不该被看到"), "only own notifications");
  assert.ok(items.every((n) => "id" in n && "kind" in n && "title" in n && "body" in n && "link" in n && "read_at" in n && "created_at" in n));

  const firstId = items[0].id as number;
  const readOne = await notifications.POST(reqJson("/api/notifications", "POST", { action: "read", id: firstId }, { cookie }));
  assert.equal(readOne.status, 200);
  const readOneBody = await jsonRes(readOne);
  assert.equal(readOneBody.updated, 1);
  assert.equal(readOneBody.unread, 1);

  // Cannot mark someone else's notification; unknown id → 404.
  const otherId = (db.prepare("SELECT id FROM notifications WHERE user_id = ?").get(otherUser) as { id: number }).id;
  assert.equal((await notifications.POST(reqJson("/api/notifications", "POST", { action: "read", id: otherId }, { cookie }))).status, 404);

  const readAll = await notifications.POST(reqJson("/api/notifications", "POST", { action: "read_all" }, { cookie }));
  assert.equal(readAll.status, 200);
  assert.equal((await jsonRes(readAll)).unread, 0);

  const badAction = await notifications.POST(reqJson("/api/notifications", "POST", { action: "nope" }, { cookie }));
  assert.equal(badAction.status, 400);
  const badId = await notifications.POST(reqJson("/api/notifications", "POST", { action: "read", id: "x" }, { cookie }));
  assert.equal(badId.status, 400);

  // Public profile: no email, stats and posts shape, 404 for unknown.
  const profRes = await userProfile.GET(new Request("http://localhost/api/users/notify_user"), { params: Promise.resolve({ handle: "Notify_User" }) });
  assert.equal(profRes.status, 200);
  const prof = await jsonRes(profRes);
  const pub = prof.user as Json;
  assert.equal(pub.handle, "notify_user");
  assert.equal(pub.display_name, "通知用户");
  assert.ok(!("email" in pub), "public profile must not expose email");
  assert.ok(!("token" in pub));
  assert.ok(!("password_hash" in pub));
  assert.ok(!JSON.stringify(prof).includes("secret@example.com"));
  assert.deepEqual(prof.stats, { teamPosts: 0, projects: 0, comments: 0 });
  assert.deepEqual(prof.posts, { teamPosts: [], projects: [] });

  const missing = await userProfile.GET(new Request("http://localhost/api/users/nobody_here"), { params: Promise.resolve({ handle: "nobody_here" }) });
  assert.equal(missing.status, 404);
});

test("route: banned user cannot login (403)", async () => {
  const register = await import("../src/app/api/auth/register/route");
  const login = await import("../src/app/api/auth/login/route");
  const me = await import("../src/app/api/auth/me/route");

  const reg = await register.POST(reqJson("/api/auth/register", "POST", { handle: "banned_user", email: "banned@example.com", password: "password123" }, { "x-forwarded-for": IP(110) }));
  const uid = ((await jsonRes(reg)).user as Json).id as number;
  const token = reg.cookies.get(SESSION_COOKIE)?.value as string;
  // Ban the user: existing session stops resolving and login returns 403.
  db.prepare("UPDATE users SET banned_until = ? WHERE id = ?").run(new Date(Date.now() + 86_400_000).toISOString(), uid);
  const meRes = await jsonRes(await me.GET(new Request("http://localhost/api/auth/me", { headers: { cookie: `${SESSION_COOKIE}=${token}` } })));
  assert.equal(meRes.user, null);
  const denied = await login.POST(reqJson("/api/auth/login", "POST", { identifier: "banned_user", password: "password123" }, { "x-forwarded-for": IP(111) }));
  assert.equal(denied.status, 403);
  assert.equal((await jsonRes(denied)).ok, false);
  // The DB used by routes (getDb) must see the same file.
  assert.equal(getDb().prepare("SELECT id FROM users WHERE handle = 'banned_user'").get() !== undefined, true);
});

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

function tmpDb(): string {
  return path.join(process.cwd(), "data", `test-posts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
}
function cleanup(p: string) {
  for (const s of ["", "-wal", "-shm"]) {
    try {
      fs.rmSync(p + s, { force: true });
    } catch {
      /* Windows may still hold the file briefly; best effort */
    }
  }
}

const TMP = tmpDb();
process.env.HACKDEX_DB = TMP;

after(async () => {
  // Close the process-wide singleton (used by the route handlers) before removing the temp DB.
  const g = globalThis as unknown as { __hackdexDb?: { db?: DatabaseSync } };
  try {
    g.__hackdexDb?.db?.close();
  } catch {
    /* already closed */
  }
  g.__hackdexDb = undefined;
  cleanup(TMP);
});

function seedEvent(db: DatabaseSync): number {
  const now = new Date();
  const start = new Date(now.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  const res = db
    .prepare(
      "INSERT INTO events (slug, title, mode, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    )
    .run(`posts-test-${Math.random().toString(36).slice(2, 8)}`, "Posts Test Hackathon", "online", start, end, now.toISOString(), now.toISOString());
  return Number(res.lastInsertRowid);
}

function makeUser(db: DatabaseSync, handle: string, display: string, role = "user"): { id: number; token: string } {
  const now = new Date().toISOString();
  const rawToken = `tok_${handle}_${Math.random().toString(36).slice(2)}_1234567890`;
  const res = db
    .prepare("INSERT INTO users (handle, display_name, email, token, role, created_at) VALUES (?,?,?,?,?,?)")
    .run(handle, display, `${handle}@example.com`, rawToken, role, now);
  const id = Number(res.lastInsertRowid);
  // Insert a session row so userFromRequest() resolves the bearer token.
  const crypto = require("node:crypto") as typeof import("node:crypto");
  const hash = crypto.createHash("sha256").update(rawToken).digest("hex");
  db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)").run(
    hash,
    id,
    now,
    new Date(Date.now() + 86_400_000).toISOString(),
  );
  return { id, token: rawToken };
}

/** Import the module graph lazily (after HACKDEX_DB is set) and return the shared DB handle. */
async function loaded() {
  const { getDb } = await import("../src/lib/db");
  const community = await import("../src/lib/community");
  const posts = await import("../src/lib/posts");
  // Use the singleton so route handlers (which call getDb()) see the same connection and rows.
  const db = getDb();
  return { db, community, posts };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

test("team posts: create with / without user_id, author handle join, update + status + ownership", async () => {
  const { db, community } = await loaded();
  try {
    const eventId = seedEvent(db);
    const alice = makeUser(db, "alice_posts", "Alice");
    const bob = makeUser(db, "bob_posts", "Bob");
    const admin = makeUser(db, "admin_posts", "Admin", "admin");

    // anonymous post (legacy flow)
    const anon = community.createTeamPost(db, { event_id: eventId, author_name: "游客小林", looking_for: "后端", message: "一起做 Agent" });
    assert.equal(anon.item.user_id, null);
    assert.equal(anon.item.author_handle, null);
    assert.equal(anon.item.status, "open");

    // account-linked post — author_name defaults to display_name via the API layer; here passed explicitly
    const owned = community.createTeamPost(db, { event_id: eventId, author_name: "Alice", role: "前端", looking_for: "后端 1 人", user_id: alice.id });
    assert.equal(owned.item.user_id, alice.id);
    assert.equal(owned.item.author_handle, "alice_posts");
    assert.equal(owned.item.author_display_name, "Alice");

    // list includes author handles
    const list = community.listTeamPosts(db, { eventId });
    assert.equal(list.length, 2);
    const found = list.find((p) => p.id === owned.id);
    assert.equal(found?.author_handle, "alice_posts");
    assert.equal(list.find((p) => p.id === anon.id)?.author_handle, null);

    // teamPostAuthorHandles maps account posts only
    const handles = community.teamPostAuthorHandles(db, list);
    assert.equal(handles.get(owned.id), "alice_posts");
    assert.equal(handles.has(anon.id), false);

    // updateTeamPost validation + mutation
    assert.throws(() => community.updateTeamPost(db, owned.id, {}), (e: unknown) => e instanceof community.CommunityError && e.status === 400);
    assert.throws(() => community.updateTeamPost(db, owned.id, { looking_for: "", message: "" }), (e: unknown) => e instanceof community.CommunityError && e.status === 400);
    assert.throws(() => community.updateTeamPost(db, owned.id, { contact: "<script>" }), (e: unknown) => e instanceof community.CommunityError && e.status === 400);
    const updated = community.updateTeamPost(db, owned.id, { looking_for: "后端 2 人", contact: "alice@example.com" });
    assert.equal(updated.looking_for, "后端 2 人");
    assert.equal(updated.contact, "alice@example.com");
    assert.equal(updated.message, null);
    assert.ok(updated.updated_at);

    // setTeamPostStatus
    const closed = community.setTeamPostStatus(db, owned.id, "closed");
    assert.equal(closed.status, "closed");
    assert.equal(community.listTeamPosts(db, { eventId }).some((p) => p.id === owned.id), false);
    assert.equal(community.listTeamPosts(db, { eventId, includeClosed: true }).some((p) => p.id === owned.id), true);
    assert.equal(community.setTeamPostStatus(db, owned.id, "open").status, "open");

    // --- API-level ownership checks (PATCH / DELETE /api/teams/[id]) ---
    const teamIdRoute = await import("../src/app/api/teams/[id]/route");
    const ctx = { params: Promise.resolve({ id: String(owned.id) }) };
    const anonCtx = { params: Promise.resolve({ id: String(anon.id) }) };

    // not signed in → 401
    const r401 = await teamIdRoute.PATCH(new Request(`http://localhost/api/teams/${owned.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "closed" }) }), ctx);
    assert.equal(r401.status, 401);

    // another account → 403
    const r403 = await teamIdRoute.PATCH(new Request(`http://localhost/api/teams/${owned.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(bob.token) }, body: JSON.stringify({ status: "closed" }) }), ctx);
    assert.equal(r403.status, 403);

    // owner → 200
    const rOk = await teamIdRoute.PATCH(new Request(`http://localhost/api/teams/${owned.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(alice.token) }, body: JSON.stringify({ status: "closed", looking_for: "后端 3 人" }) }), ctx);
    assert.equal(rOk.status, 200);
    const okBody = (await rOk.json()) as { ok: boolean; item: { status: string; looking_for: string } };
    assert.equal(okBody.item.status, "closed");
    assert.equal(okBody.item.looking_for, "后端 3 人");

    // admin → 200, and can manage anonymous (legacy) posts
    const rAdmin = await teamIdRoute.PATCH(new Request(`http://localhost/api/teams/${anon.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(admin.token) }, body: JSON.stringify({ status: "closed" }) }), anonCtx);
    assert.equal(rAdmin.status, 200);

    // DELETE by non-owner → 403, by owner → 200
    const d403 = await teamIdRoute.DELETE(new Request(`http://localhost/api/teams/${owned.id}`, { method: "DELETE", headers: bearer(bob.token) }), ctx);
    assert.equal(d403.status, 403);
    const dOk = await teamIdRoute.DELETE(new Request(`http://localhost/api/teams/${owned.id}`, { method: "DELETE", headers: bearer(alice.token) }), ctx);
    assert.equal(dOk.status, 200);
    assert.equal(community.getTeamPost(db, owned.id), null);

    // legacy anonymous post remains deletable without a session (admin-open MVP model)
    const dLegacy = await teamIdRoute.DELETE(new Request(`http://localhost/api/teams/${anon.id}`, { method: "DELETE" }), anonCtx);
    assert.equal(dLegacy.status, 200);
    assert.equal(community.getTeamPost(db, anon.id), null);
  } finally {
    void db;
  }
});

test("team post API: POST /api/teams links signed-in user, defaults author_name", async () => {
  const { db, community } = await loaded();
  try {
    const eventId = seedEvent(db);
    const carol = makeUser(db, "carol_posts", "Carol");
    const route = await import("../src/app/api/teams/route");
    const req = new Request("http://localhost/api/teams", {
      method: "POST",
      headers: { "content-type": "application/json", ...bearer(carol.token) },
      body: JSON.stringify({ event_id: eventId, looking_for: "设计师" }),
    });
    const res = await route.POST(req);
    assert.equal(res.status, 201);
    const body = (await res.json()) as { ok: boolean; id: number; item: { author_name: string; user_id: number | null; author_handle: string | null } };
    assert.equal(body.item.author_name, "Carol");
    assert.equal(body.item.user_id, carol.id);
    assert.equal(body.item.author_handle, "carol_posts");

    // anonymous without author_name → 400
    const anonReq = new Request("http://localhost/api/teams", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ event_id: eventId, looking_for: "设计师" }),
    });
    const anonRes = await route.POST(anonReq);
    assert.equal(anonRes.status, 400);

    // anonymous with author_name → 201, user_id null
    const anonOk = await route.POST(
      new Request("http://localhost/api/teams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event_id: eventId, author_name: "路人甲", looking_for: "前端" }) }),
    );
    assert.equal(anonOk.status, 201);
    const anonBody = (await anonOk.json()) as { item: { user_id: number | null; author_handle: string | null } };
    assert.equal(anonBody.item.user_id, null);
    assert.equal(anonBody.item.author_handle, null);
    void community;
  } finally {
    void db;
  }
});

test("projects: user_id, author handle, owner/admin/token management, API PATCH/DELETE", async () => {
  const { db, community } = await loaded();
  try {
    const eventId = seedEvent(db);
    const dave = makeUser(db, "dave_posts", "Dave");
    const erin = makeUser(db, "erin_posts", "Erin");
    const admin = makeUser(db, "admin_proj", "Admin", "admin");

    const owned = community.createProject(db, { title: "EcoLoop", summary: "碳足迹追踪助手，展示碳排放", tags: ["ai", "nextjs"], user_id: dave.id });
    assert.equal(owned.item.user_id, dave.id);
    assert.equal(owned.item.author_handle, "dave_posts");
    assert.equal(owned.item.author_display_name, "Dave");

    const anon = community.createProject(db, { title: "Anon Project", summary: "匿名提交的项目，演示用", event_id: eventId });
    assert.equal(anon.item.user_id, null);
    assert.equal(anon.item.author_handle, null);

    // listProjects joins author handles
    const list = community.listProjects(db, {});
    assert.equal(list.find((p) => p.id === owned.id)?.author_handle, "dave_posts");
    assert.equal(list.find((p) => p.id === anon.id)?.author_handle, null);
    assert.equal(community.projectAuthorHandles(db, list).get(owned.id), "dave_posts");

    // updateProjectAsOwner: owner OK, non-owner 403, admin OK
    const byOwner = community.updateProjectAsOwner(db, owned.id, { userId: dave.id, isAdmin: false }, { title: "EcoLoop v2", tags: "ai, agent" });
    assert.equal(byOwner.title, "EcoLoop v2");
    assert.deepEqual(byOwner.tags, ["ai", "agent"]);
    assert.ok(byOwner.updated_at);
    assert.throws(() => community.updateProjectAsOwner(db, owned.id, { userId: erin.id, isAdmin: false }, { title: "Hijack" }), (e: unknown) => e instanceof community.CommunityError && e.status === 403);
    assert.equal(community.canManageProject(db, owned.id, { userId: erin.id, isAdmin: false }), false);
    assert.equal(community.canManageProject(db, owned.id, { userId: erin.id, isAdmin: true }), true);
    assert.equal(community.canManageProject(db, owned.id, { userId: null, isAdmin: false, ownerToken: owned.owner_token }), true);
    const byAdmin = community.updateProjectAsOwner(db, owned.id, { userId: erin.id, isAdmin: true }, { team_name: "Admin Edit" });
    assert.equal(byAdmin.team_name, "Admin Edit");

    // legacy token path still works through updateProjectAsOwner
    const byToken = community.updateProjectAsOwner(db, anon.id, { userId: null, isAdmin: false, ownerToken: anon.owner_token }, { members: "小林、Alex" });
    assert.equal(byToken.members, "小林、Alex");
    assert.throws(() => community.updateProjectAsOwner(db, anon.id, { userId: null, isAdmin: false, ownerToken: "wrong-token" }, { members: "x" }), (e: unknown) => e instanceof community.CommunityError && e.status === 403);

    // getProjectOwnerToken only for the linked account
    assert.equal(community.getProjectOwnerToken(db, owned.id, dave.id), owned.owner_token);
    assert.equal(community.getProjectOwnerToken(db, owned.id, erin.id), null);

    // --- API level ---
    const projRoute = await import("../src/app/api/projects/route");
    const projIdRoute = await import("../src/app/api/projects/[id]/route");
    const createRes = await projRoute.POST(
      new Request("http://localhost/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(erin.token) },
        body: JSON.stringify({ title: "Erin's App", summary: "一个用于测试的作品，简介够长", tags: ["web"] }),
      }),
    );
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: number; owner_token: string; item: { user_id: number | null; author_handle: string | null } };
    assert.equal(created.item.user_id, erin.id);
    assert.equal(created.item.author_handle, "erin_posts");

    const patchCtx = { params: Promise.resolve({ id: String(created.id) }) };
    // anonymous WITHOUT token → 403
    const noToken = await projIdRoute.PATCH(new Request(`http://localhost/api/projects/${created.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Nope" }) }), patchCtx);
    assert.equal(noToken.status, 403);
    // other account → 403
    const otherUser = await projIdRoute.PATCH(new Request(`http://localhost/api/projects/${created.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(dave.token) }, body: JSON.stringify({ title: "Nope" }) }), patchCtx);
    assert.equal(otherUser.status, 403);
    // owner without token → 200
    const ownerPatch = await projIdRoute.PATCH(new Request(`http://localhost/api/projects/${created.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(erin.token) }, body: JSON.stringify({ title: "Erin's App v2" }) }), patchCtx);
    assert.equal(ownerPatch.status, 200);
    const ownerBody = (await ownerPatch.json()) as { item: { title: string } };
    assert.equal(ownerBody.item.title, "Erin's App v2");
    // legacy token without session → 200
    const tokenPatch = await projIdRoute.PATCH(new Request(`http://localhost/api/projects/${created.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner_token: created.owner_token, team_name: "Erin Team" }) }), patchCtx);
    assert.equal(tokenPatch.status, 200);
    // admin without token → 200
    const adminPatch = await projIdRoute.PATCH(new Request(`http://localhost/api/projects/${created.id}`, { method: "PATCH", headers: { "content-type": "application/json", ...bearer(admin.token) }, body: JSON.stringify({ members: "Erin" }) }), patchCtx);
    assert.equal(adminPatch.status, 200);

    // DELETE: other account 403, owner 200
    const delOther = await projIdRoute.DELETE(new Request(`http://localhost/api/projects/${created.id}`, { method: "DELETE", headers: bearer(dave.token) }), patchCtx);
    assert.equal(delOther.status, 403);
    const delOwner = await projIdRoute.DELETE(new Request(`http://localhost/api/projects/${created.id}`, { method: "DELETE", headers: bearer(erin.token) }), patchCtx);
    assert.equal(delOwner.status, 200);
    assert.equal(community.getProject(db, created.id), null);

    // DELETE anonymous project with legacy ?token=
    const delAnon = await projIdRoute.DELETE(new Request(`http://localhost/api/projects/${anon.id}?token=${encodeURIComponent(anon.owner_token)}`, { method: "DELETE" }), { params: Promise.resolve({ id: String(anon.id) }) });
    assert.equal(delAnon.status, 200);
    assert.equal(community.getProject(db, anon.id), null);
  } finally {
    void db;
  }
});

test("reports + comments: dedupe, validation, moderation, hide, delete ownership, /api endpoints", async () => {
  const { db, community, posts } = await loaded();
  try {
    const eventId = seedEvent(db);
    const user = makeUser(db, "frank_posts", "Frank");
    const admin = makeUser(db, "admin_mod", "Mod", "admin");

    const tp = community.createTeamPost(db, { event_id: eventId, author_name: "Frank", looking_for: "队友", user_id: user.id });
    const proj = community.createProject(db, { title: "Report Target", summary: "用于举报测试的作品，简介足够长", user_id: user.id });

    // report validation
    assert.equal(posts.createReport(db, { target_type: "team_post", target_id: tp.id, reason: "not-a-reason" }).status, 400);
    assert.equal(posts.createReport(db, { target_type: "team_post", target_id: 999999, reason: "spam" }).status, 404);
    assert.equal(posts.createReport(db, { target_type: "nope" as never, target_id: tp.id, reason: "spam" }).status, 400);

    // create + dedupe for the same reporter
    const r1 = posts.createReport(db, { target_type: "team_post", target_id: tp.id, reason: "spam", detail: "广告", reporter_key: "user:1" });
    assert.equal(r1.ok, true);
    assert.equal(r1.status, 201);
    const r2 = posts.createReport(db, { target_type: "team_post", target_id: tp.id, reason: "abuse", reporter_key: "user:1" });
    assert.equal(r2.status, 200);
    assert.equal(r2.id, r1.id);
    // different reporter → new row
    const r3 = posts.createReport(db, { target_type: "team_post", target_id: tp.id, reason: "fake", reporter_key: "ip:1.2.3.4" });
    assert.equal(r3.status, 201);
    assert.notEqual(r3.id, r1.id);

    // report_count increment maintained
    assert.equal(community.getTeamPost(db, tp.id)?.report_count, 2);

    // listReports enriches target info; pendingReportCount
    const pending = posts.listReports(db, "pending");
    assert.ok(pending.length >= 2);
    const mine = pending.find((r) => r.id === r1.id);
    assert.ok(mine?.target_title?.includes("Frank"));
    assert.ok(posts.pendingReportCount(db) >= 2);

    // moderateContent: hide / restore / delete for team_post
    assert.equal(posts.moderateContent(db, "team_post", tp.id, "hide"), true);
    assert.equal(community.getTeamPost(db, tp.id)?.status, "hidden");
    assert.equal(posts.moderateContent(db, "team_post", tp.id, "restore"), true);
    assert.equal(community.getTeamPost(db, tp.id)?.status, "open");
    assert.equal(posts.moderateContent(db, "team_post", 999999, "hide"), false);

    // moderateContent for projects
    assert.equal(posts.moderateContent(db, "project", proj.id, "hide"), true);
    assert.equal(community.getProject(db, proj.id)?.status, "hidden");
    assert.equal(posts.moderateContent(db, "project", proj.id, "restore"), true);
    assert.equal(community.getProject(db, proj.id)?.status, "published");

    // --- comments ---
    assert.equal(posts.createComment(db, { targetType: "team_post", targetId: 999999, authorName: "A", body: "你好" }).status, 404);
    assert.equal(posts.createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "A", body: "x" }).status, 400);
    const cAnon = posts.createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "游客", body: "匿名评论一条" });
    assert.equal(cAnon.status, 201);
    const cAnonId = cAnon.id!;
    const cUser = posts.createComment(db, { targetType: "team_post", targetId: tp.id, authorName: "Frank", body: "账号评论一条", userId: user.id });
    assert.equal(cUser.status, 201);
    const cUserId = cUser.id!;
    const cProj = posts.createComment(db, { targetType: "project", targetId: proj.id, authorName: "游客", body: "作品评论一条" });
    assert.equal(cProj.status, 201);
    const cProjId = cProj.id!;

    const list = posts.listComments(db, "team_post", tp.id);
    assert.equal(list.length, 2);
    assert.equal(list.find((c) => c.id === cUserId)?.author_handle, "frank_posts");
    assert.equal(list.find((c) => c.id === cAnonId)?.author_handle, null);
    assert.equal(posts.listComments(db, "project", proj.id).length, 1);

    // comment count helper (per target type)
    assert.equal(posts.commentCounts(db, "team_post", [tp.id, proj.id]).get(tp.id), 2);
    assert.equal(posts.commentCounts(db, "team_post", [tp.id, proj.id]).get(proj.id), undefined);

    // hide comment → excluded from public list, shown with includeHidden, restore brings it back
    assert.equal(posts.moderateContent(db, "comment", cAnonId, "hide"), true);
    assert.equal(posts.listComments(db, "team_post", tp.id).length, 1);
    assert.equal(posts.listComments(db, "team_post", tp.id, true).length, 2);
    assert.equal(posts.moderateContent(db, "comment", cAnonId, "restore"), true);
    assert.equal(posts.listComments(db, "team_post", tp.id).length, 2);
    assert.equal(posts.targetExists(db, "comment", cAnonId), true);

    // canManagePost matrix
    assert.equal(posts.canManagePost({ user_id: user.id }, { userId: user.id, isAdmin: false }), true);
    assert.equal(posts.canManagePost({ user_id: user.id }, { userId: 999, isAdmin: false }), false);
    assert.equal(posts.canManagePost({ user_id: user.id }, { userId: null, isAdmin: true }), true);
    assert.equal(posts.canManagePost({ user_id: null, owner_token: "t1" }, { userId: null, isAdmin: false, ownerToken: "t1" }), true);
    assert.equal(posts.canManagePost({ user_id: null, owner_token: "t1" }, { userId: 5, isAdmin: false, ownerToken: "nope" }), false);

    // --- API: /api/reports ---
    const reportsRoute = await import("../src/app/api/reports/route");
    const getReports = await reportsRoute.GET();
    assert.equal(getReports.status, 405);

    const repNoAuth = await reportsRoute.POST(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, reason: "off_topic", detail: "和赛事无关" }),
      }),
    );
    assert.equal(repNoAuth.status, 201);
    const repBody = (await repNoAuth.json()) as { ok: boolean; id: number };
    assert.equal(repBody.ok, true);
    assert.ok(repBody.id > 0);
    // same IP again → dedupe 200
    const repAgain = await reportsRoute.POST(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, reason: "off_topic" }),
      }),
    );
    assert.equal(repAgain.status, 200);
    // validation errors
    const repBad = await reportsRoute.POST(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.11" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, reason: "nope" }),
      }),
    );
    assert.equal(repBad.status, 400);
    const repMissing = await reportsRoute.POST(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.12" },
        body: JSON.stringify({ target_type: "comment", target_id: 999999, reason: "spam" }),
      }),
    );
    assert.equal(repMissing.status, 404);
    // signed-in reporter key records user:<id>
    const repUser = await reportsRoute.POST(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(user.token) },
        body: JSON.stringify({ target_type: "comment", target_id: cProjId, reason: "spam" }),
      }),
    );
    assert.equal(repUser.status, 201);
    const row = db.prepare("SELECT reporter_key FROM post_reports WHERE id = ?").get(((await repUser.json()) as { id: number }).id) as { reporter_key: string };
    assert.equal(row.reporter_key, `user:${user.id}`);

    // --- API: /api/comments ---
    const commentsRoute = await import("../src/app/api/comments/route");
    const commentsIdRoute = await import("../src/app/api/comments/[id]/route");

    const getComments = await commentsRoute.GET(new Request(`http://localhost/api/comments?target_type=project&target_id=${proj.id}`));
    assert.equal(getComments.status, 200);
    const getBody = (await getComments.json()) as { ok: boolean; items: { id: number; body: string; author_handle: string | null }[] };
    assert.ok(getBody.items.some((c) => c.id === cProjId));
    const badTarget = await commentsRoute.GET(new Request("http://localhost/api/comments?target_type=nope&target_id=1"));
    assert.equal(badTarget.status, 400);

    // anonymous comment needs author_name 2–40 chars
    const cBadName = await commentsRoute.POST(
      new Request("http://localhost/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, body: "评论内容", author_name: "A" }),
      }),
    );
    assert.equal(cBadName.status, 400);
    // anonymous comment OK
    const cAnonApi = await commentsRoute.POST(
      new Request("http://localhost/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.5" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, body: "匿名 API 评论", author_name: "路人乙" }),
      }),
    );
    assert.equal(cAnonApi.status, 201);
    const cAnonBody = (await cAnonApi.json()) as { id: number; item: { user_id: number | null; author_handle: string | null; author_name: string } };
    assert.equal(typeof cAnonBody.id, "number");
    assert.equal(cAnonBody.item.user_id, null);
    assert.equal(cAnonBody.item.author_handle, null);
    assert.equal(cAnonBody.item.author_name, "路人乙");
    // signed-in comment uses display_name + user_id, ignores supplied author_name
    const cUserApi = await commentsRoute.POST(
      new Request("http://localhost/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(user.token) },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, body: "账号 API 评论", author_name: "乱填的名字" }),
      }),
    );
    assert.equal(cUserApi.status, 201);
    const cUserBody = (await cUserApi.json()) as { id: number; item: { user_id: number | null; author_handle: string | null; author_name: string } };
    assert.equal(cUserBody.item.user_id, user.id);
    assert.equal(cUserBody.item.author_handle, "frank_posts");
    assert.equal(cUserBody.item.author_name, "Frank");
    // body too short → 400
    const cShort = await commentsRoute.POST(
      new Request("http://localhost/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.6" },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, body: "x", author_name: "路人丙" }),
      }),
    );
    assert.equal(cShort.status, 400);

    // DELETE: anonymous → 401; other user → 403; owner → 200; admin can delete anonymous
    const delAnonCtx = { params: Promise.resolve({ id: String(cAnonBody.id) }) };
    const delUserCtx = { params: Promise.resolve({ id: String(cUserBody.id) }) };
    const d401 = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE" }), delUserCtx);
    assert.equal(d401.status, 401);
    const d403 = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE", headers: bearer(admin.token) }), delUserCtx);
    // admin CAN delete any comment → 200
    assert.equal(d403.status, 200);
    void d403;
    // user can't delete an anonymous comment
    const dAnonByUser = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE", headers: bearer(user.token) }), delAnonCtx);
    assert.equal(dAnonByUser.status, 403);
    // admin deletes the anonymous comment
    const dAnonByAdmin = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE", headers: bearer(admin.token) }), delAnonCtx);
    assert.equal(dAnonByAdmin.status, 200);
    assert.equal(posts.listComments(db, "project", proj.id).some((c) => c.id === cAnonBody.id), false);
    // owner deletes own comment
    const cUser2 = posts.createComment(db, { targetType: "project", targetId: proj.id, authorName: "Frank", body: "再发一条账号评论", userId: user.id });
    const dOwn = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE", headers: bearer(user.token) }), { params: Promise.resolve({ id: String(cUser2.id) }) });
    // Another signed-in user cannot delete Frank's comment
    const other = makeUser(db, "gina_posts", "Gina");
    const cFrank = posts.createComment(db, { targetType: "project", targetId: proj.id, authorName: "Frank", body: "Frank 的评论", userId: user.id });
    const dOther = await commentsIdRoute.DELETE(new Request("http://localhost/api/comments/1", { method: "DELETE", headers: bearer(other.token) }), { params: Promise.resolve({ id: String(cFrank.id) }) });
    assert.equal(dOther.status, 403);
    assert.equal(dOwn.status, 200);

    // banned account cannot comment (403) even with a valid session
    const banned = makeUser(db, "banned_posts", "Banned");
    db.prepare("UPDATE users SET banned_until = ? WHERE id = ?").run(new Date(Date.now() + 86_400_000).toISOString(), banned.id);
    const cBanned = await commentsRoute.POST(
      new Request("http://localhost/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(banned.token) },
        body: JSON.stringify({ target_type: "project", target_id: proj.id, body: "封禁账号的评论", author_name: "Banned" }),
      }),
    );
    assert.equal(cBanned.status, 403);
    const tBanned = await (await import("../src/app/api/teams/route")).POST(
      new Request("http://localhost/api/teams", {
        method: "POST",
        headers: { "content-type": "application/json", ...bearer(banned.token) },
        body: JSON.stringify({ event_id: eventId, looking_for: "队友" }),
      }),
    );
    assert.equal(tBanned.status, 403);

    // admin GET sees hidden comments with status; public GET does not
    const cHidden = posts.createComment(db, { targetType: "project", targetId: proj.id, authorName: "游客", body: "将被隐藏的评论" });
    posts.moderateContent(db, "comment", cHidden.id!, "hide");
    const pubGet = (await (await commentsRoute.GET(new Request(`http://localhost/api/comments?target_type=project&target_id=${proj.id}`))).json()) as { items: { id: number }[] };
    assert.equal(pubGet.items.some((c) => c.id === cHidden.id), false);
    const adminGet = (await (
      await commentsRoute.GET(new Request(`http://localhost/api/comments?target_type=project&target_id=${proj.id}`, { headers: bearer(admin.token) }))
    ).json()) as { items: { id: number; status?: string }[] };
    const hiddenRow = adminGet.items.find((c) => c.id === cHidden.id);
    assert.equal(hiddenRow?.status, "hidden");
  } finally {
    void db;
  }
});


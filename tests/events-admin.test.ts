import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../src/lib/db";
import { registerSources, insertEvent, indexEventFts } from "../src/lib/ingest/pipeline";
import { mergeAttached } from "../src/lib/ingest/merge";
import { finalizeRecord } from "../src/lib/ingest/normalize";
import { createManualEvent, updateEventFields, setEventActive, setFeatured, approveSubmission, rejectSubmission, reopenSubmission, resolveEventRef, ensureManualSource, isValidDateOnly } from "../src/lib/events-admin";

function tmpDb(): string {
  return path.join(process.cwd(), "data", `test-admin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
}
function cleanup(p: string) {
  for (const s of ["", "-wal", "-shm"]) fs.rmSync(p + s, { force: true });
}

function ftsRow(db: ReturnType<typeof openDb>, id: number): { title: string } | undefined {
  return db.prepare("SELECT title FROM events_fts WHERE rowid = ?").get(id) as { title: string } | undefined;
}

test("createManualEvent → row + manual source + manual_override + FTS", () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    const now = new Date("2026-12-23T00:00:00Z");
    const res = createManualEvent(
      db,
      {
        title: "2027 春季 AI Agent 黑客松",
        organizer: "测试主办方",
        official_url: "https://example.org/agent-hack",
        apply_url: "https://example.org/agent-apply",
        start_date: "2027-03-01",
        end_date: "2027-03-03",
        reg_deadline: "2027-02-20",
        mode: "hybrid",
        city: "上海",
        prize_raw: "总奖池 10 万元",
        description: "面向开发者的 AI Agent 黑客松",
        category: "ai",
        fee_raw: "免费",
        eligibility: ["students", "open"],
        tags: ["Agent", "上海"],
      },
      now,
    );
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.ok(res.id && res.slug);

    // manual source registered with trust 1.0
    const src = db.prepare("SELECT id, name, kind, trust_weight, enabled FROM sources WHERE id = 'manual'").get() as { name: string; kind: string; trust_weight: number; enabled: number };
    assert.equal(src.kind, "manual");
    assert.equal(src.trust_weight, 1);
    assert.equal(src.enabled, 1);

    const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(res.id) as Record<string, unknown>;
    assert.equal(ev.title, "2027 春季 AI Agent 黑客松");
    assert.equal(ev.manual_override, 1);
    assert.equal(ev.mode, "hybrid");
    assert.equal(ev.city, "上海");
    assert.equal(ev.country_code, "CN");
    assert.equal(ev.start_date, "2027-03-01");
    assert.equal(ev.reg_deadline, "2027-02-20T23:59:59Z");
    assert.equal(ev.official_url, "https://example.org/agent-hack");
    assert.equal(ev.apply_url, "https://example.org/agent-apply");
    assert.equal(ev.cost, "free");
    assert.ok((ev.prize_cny as number) > 0, "prize parsed to CNY");
    assert.equal(ev.is_active, 1);
    assert.equal(ev.source_count, 1);

    // source record attached
    const es = db.prepare("SELECT source_id, external_id, is_active FROM event_sources WHERE event_id = ?").all(res.id) as { source_id: string; external_id: string; is_active: number }[];
    assert.equal(es.length, 1);
    assert.equal(es[0].source_id, "manual");
    assert.ok(es[0].external_id.startsWith("manual:"));
    assert.equal(es[0].is_active, 1);

    // collections
    const cats = (db.prepare("SELECT category FROM event_categories WHERE event_id = ?").all(res.id) as { category: string }[]).map((r) => r.category);
    assert.deepEqual(cats, ["ai"]);
    const el = (db.prepare("SELECT key FROM event_eligibility WHERE event_id = ? ORDER BY key").all(res.id) as { key: string }[]).map((r) => r.key);
    assert.deepEqual(el, ["open", "students"]);
    const tags = (db.prepare("SELECT tag FROM event_tags WHERE event_id = ? ORDER BY tag").all(res.id) as { tag: string }[]).map((r) => r.tag);
    assert.deepEqual(tags, ["Agent", "上海"]);

    // FTS row exists and is searchable by a CJK bigram
    const fts = ftsRow(db, res.id);
    assert.ok(fts);
    assert.ok(fts!.title.includes("黑客"));
    const hit = db.prepare("SELECT rowid FROM events_fts WHERE events_fts MATCH ?").get("黑客") as { rowid: number } | undefined;
    assert.equal(hit?.rowid, res.id);

    // quality score set
    assert.ok(typeof ev.quality_score === "number" && (ev.quality_score as number) > 0);

    // validation errors
    const bad = createManualEvent(db, { title: "x", start_date: "2026-02-30", end_date: "2026-01-01", official_url: "javascript:alert(1)", mode: "teleport", category: "nope" }, now);
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 4);
    assert.equal(isValidDateOnly("2026-02-30"), false);
    assert.equal(isValidDateOnly("2026-02-28"), true);

    // ensureManualSource is idempotent
    ensureManualSource(db);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM sources WHERE id = 'manual'").get() as { n: number }).n, 1);
  } finally {
    db.close();
    cleanup(p);
  }
});

test("updateEventFields applies valid patch, records changes, rejects invalid values", () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    registerSources(db);
    const now = new Date("2026-12-23T00:00:00Z");
    const rec = finalizeRecord(
      { sourceId: "devpost", externalId: "u1", sourceUrl: "https://x.devpost.com/u1", title: "Old Admin Title Hackathon", organizer: "Acme", startDate: "2027-01-10", endDate: "2027-01-12", regDeadline: "2027-01-05T00:00:00Z", mode: "online" },
      now,
    );
    const id = insertEvent(db, mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]), rec.title, rec.externalId, now.toISOString());
    indexEventFts(db, id);
    db.prepare("INSERT INTO event_sources (event_id, source_id, external_id, source_url, title, raw_hash, extracted_json, is_active, first_seen_at, last_seen_at, last_changed_at) VALUES (?,?,?,?,?,?,?,1,?,?,?)").run(
      id, "devpost", rec.externalId, rec.sourceUrl, rec.title, "x", JSON.stringify(rec), now.toISOString(), now.toISOString(), now.toISOString(),
    );

    const res = updateEventFields(
      db,
      id,
      {
        title: "New Admin Title Hackathon 2027",
        organizer: "Acme Labs",
        mode: "hybrid",
        city: "深圳",
        start_date: "2027-01-15",
        end_date: "2027-01-17",
        reg_deadline: "2027-01-10",
        prize_raw: "总奖池 $10,000",
        official_url: "https://example.org/new",
        apply_url: "https://example.org/apply",
        description: "Updated description",
        fee_raw: "S$68/人",
        categories: ["ai", "web3"],
        eligibility: ["students", "professionals"],
        tags: ["Agent", "AI"],
        featured: true,
        curated_note: "重点推荐",
        unknown_key: "ignored",
      },
      "tester",
      now,
    );
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    for (const f of ["title", "mode", "city", "start_date", "reg_deadline", "prize_raw", "official_url", "apply_url", "description", "fee_raw", "categories", "eligibility", "tags", "featured", "curated_note"]) {
      assert.ok(res.applied.includes(f), `applied should include ${f}`);
    }

    const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(id) as Record<string, unknown>;
    assert.equal(ev.title, "New Admin Title Hackathon 2027");
    assert.equal(ev.organizer, "Acme Labs");
    assert.equal(ev.mode, "hybrid");
    assert.equal(ev.city, "深圳");
    assert.equal(ev.country_code, "CN");
    assert.equal(ev.start_date, "2027-01-15");
    assert.equal(ev.reg_deadline, "2027-01-10T23:59:59Z");
    assert.equal(ev.official_url, "https://example.org/new");
    assert.equal(ev.cost, "paid");
    assert.equal(ev.fee_amount, 68);
    assert.equal(ev.fee_currency, "SGD");
    assert.ok((ev.fee_cny as number) > 0);
    assert.ok((ev.prize_cny as number) > 0);
    assert.equal(ev.manual_override, 1);
    assert.equal(ev.featured, 1);
    assert.equal(ev.curated_note, "重点推荐");
    assert.equal(ev.verified_by, "tester");
    assert.equal(ev.last_verified_at, now.toISOString());

    // change log rows written (old → new)
    const changes = db.prepare("SELECT field, old_value, new_value FROM event_changes WHERE event_id = ? ORDER BY id").all(id) as { field: string; old_value: string | null; new_value: string | null }[];
    const titleChange = changes.find((c) => c.field === "title");
    assert.ok(titleChange);
    assert.equal(titleChange!.old_value, "Old Admin Title Hackathon");
    assert.equal(titleChange!.new_value, "New Admin Title Hackathon 2027");
    assert.ok(changes.some((c) => c.field === "organizer" && c.new_value === "Acme Labs"));
    assert.ok(changes.some((c) => c.field === "reg_deadline"));
    assert.ok(changes.some((c) => c.field === "mode" && c.new_value === "hybrid"));
    assert.ok(changes.some((c) => c.field === "cost" && c.new_value === "paid"));

    // collections rewritten
    const cats = (db.prepare("SELECT category FROM event_categories WHERE event_id = ? ORDER BY category").all(id) as { category: string }[]).map((r) => r.category);
    assert.deepEqual(cats, ["ai", "web3"]);
    const el = (db.prepare("SELECT key FROM event_eligibility WHERE event_id = ? ORDER BY key").all(id) as { key: string }[]).map((r) => r.key);
    assert.deepEqual(el, ["professionals", "students"]);
    const tags = (db.prepare("SELECT tag FROM event_tags WHERE event_id = ? ORDER BY tag").all(id) as { tag: string }[]).map((r) => r.tag);
    assert.deepEqual(tags, ["AI", "Agent"]);

    // FTS reflects the new title, city and categories
    const fts = ftsRow(db, id);
    assert.ok(fts && fts.title.includes("Admin"));
    const hit = db.prepare("SELECT rowid FROM events_fts WHERE events_fts MATCH ?").get("Admin") as { rowid: number } | undefined;
    assert.equal(hit?.rowid, id);

    // no-op patch → nothing applied, ok
    const noop = updateEventFields(db, id, { title: ev.title, mode: "hybrid" }, "tester", now);
    assert.equal(noop.ok, true);
    assert.equal(noop.applied.length, 0);

    // invalid values rejected
    const bad = updateEventFields(
      db,
      id,
      { title: "x", start_date: "2026-02-30", end_date: "2025-01-01", reg_deadline: "2028-01-01", mode: "teleport", official_url: "javascript:alert(1)", apply_url: "ftp://x", team_min: 5, team_max: 2, fee_raw: "面议面议" },
      "tester",
      now,
    );
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 6, JSON.stringify(bad.errors));
    // nothing was changed by the invalid patch
    const still = db.prepare("SELECT title, mode, official_url FROM events WHERE id = ?").get(id) as { title: string; mode: string; official_url: string };
    assert.equal(still.title, "New Admin Title Hackathon 2027");
    assert.equal(still.mode, "hybrid");
    assert.equal(still.official_url, "https://example.org/new");

    // setFeatured
    assert.equal(setFeatured(db, id, false, "tester"), true);
    assert.equal((db.prepare("SELECT featured FROM events WHERE id = ?").get(id) as { featured: number }).featured, 0);
  } finally {
    db.close();
    cleanup(p);
  }
});

test("setEventActive hides (removes FTS) and restores (re-adds FTS)", () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    const now = new Date("2026-12-23T00:00:00Z");
    // 1) source-driven event
    registerSources(db);
    const rec = finalizeRecord(
      { sourceId: "devpost", externalId: "h1", sourceUrl: "https://x.devpost.com/h1", title: "Visibility Test Hackathon", organizer: "Acme", startDate: "2027-02-01", endDate: "2027-02-02", regDeadline: "2027-01-25T00:00:00Z", mode: "offline", cityZh: "北京", description: "desc" },
      now,
    );
    const id = insertEvent(db, mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]), rec.title, rec.externalId, now.toISOString());
    indexEventFts(db, id);
    db.prepare("INSERT INTO event_sources (event_id, source_id, external_id, source_url, title, raw_hash, extracted_json, is_active, first_seen_at, last_seen_at, last_changed_at) VALUES (?,?,?,?,?,?,?,1,?,?,?)").run(
      id, "devpost", rec.externalId, rec.sourceUrl, rec.title, "x", JSON.stringify(rec), now.toISOString(), now.toISOString(), now.toISOString(),
    );
    assert.ok(ftsRow(db, id));

    const hidden = setEventActive(db, id, false, "链接失效", now.toISOString());
    assert.equal(hidden.ok, true);
    assert.equal((db.prepare("SELECT is_active, curated_note FROM events WHERE id = ?").get(id) as { is_active: number; curated_note: string }).is_active, 0);
    assert.equal(ftsRow(db, id), undefined, "FTS row removed on hide");
    const searchHit = db.prepare("SELECT rowid FROM events_fts WHERE events_fts MATCH ?").get("Visibility") as { rowid: number } | undefined;
    assert.equal(searchHit, undefined);

    const restored = setEventActive(db, id, true, null, now.toISOString());
    assert.equal(restored.ok, true);
    assert.equal((db.prepare("SELECT is_active FROM events WHERE id = ?").get(id) as { is_active: number }).is_active, 1);
    const fts = ftsRow(db, id);
    assert.ok(fts, "FTS row re-added on restore");
    assert.ok(fts!.title.includes("Visibility"));
    assert.ok(db.prepare("SELECT rowid FROM events_fts WHERE events_fts MATCH ?").get("Visibility"));

    // 2) curated (manual_override) event keeps its edits across hide/restore
    const manual = createManualEvent(db, { title: "手动精选赛事 Manual Override", mode: "online", description: "原始描述" }, now);
    assert.ok(manual.id);
    const upd = updateEventFields(db, manual.id!, { title: "人工改名后的精选赛事", curated_note: "保留" }, "tester", now);
    assert.equal(upd.ok, true);
    assert.equal(setEventActive(db, manual.id!, false, null, now.toISOString()).ok, true);
    assert.equal(ftsRow(db, manual.id!), undefined);
    assert.equal(setEventActive(db, manual.id!, true, null, now.toISOString()).ok, true);
    const ev2 = db.prepare("SELECT title, is_active, manual_override FROM events WHERE id = ?").get(manual.id!) as { title: string; is_active: number; manual_override: number };
    assert.equal(ev2.title, "人工改名后的精选赛事", "manual edits preserved on restore");
    assert.equal(ev2.is_active, 1);
    assert.equal(ev2.manual_override, 1);
    assert.ok(ftsRow(db, manual.id!));

    // missing event → error
    assert.equal(setEventActive(db, 99999, true).ok, false);
  } finally {
    db.close();
    cleanup(p);
  }
});

test("submissions: approve creates new event or merges into existing; reject / reopen", () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const db = openDb();
  try {
    const now = new Date("2026-12-23T00:00:00Z");
    const ts = now.toISOString();
    const ins = db.prepare(
      `INSERT INTO submissions (title, organizer, official_url, apply_url, mode, city, start_date, end_date, reg_deadline, prize_raw, description, fee_raw, contact, submitter, email, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    const sNew = Number(ins.run("用户投稿新赛事 Hack", "投稿主办", "https://example.org/sub-new", "https://example.org/sub-new-apply", "online", "", "2027-04-01", "2027-04-02", "2027-03-25", "¥20,000", "来自用户投稿", "免费", "wx: abc", "小明", "a@example.com", "pending", ts).lastInsertRowid);
    const sMerge = Number(ins.run("用户投稿补充信息 Hack", "另一主办", "https://example.org/sub-merge", null, "offline", "杭州", "2027-05-01", "2027-05-02", "2027-04-28", "", "补充说明", "¥100", "", "小红", "b@example.com", "pending", ts).lastInsertRowid);
    const sReject = Number(ins.run("会被驳回的投稿 Hackathon", "", "https://example.org/reject-me", null, "unknown", "", "", "", "", "", "", "", "", "路人", null, "pending", ts).lastInsertRowid);

    // --- approve → new manual event ---
    const a1 = approveSubmission(db, sNew, { label: "admin" }, { reviewer_note: "信息完整" }, now);
    assert.equal(a1.ok, true, JSON.stringify(a1.errors));
    assert.equal(a1.merged, false);
    assert.ok(a1.eventId && a1.slug);
    const ev1 = db.prepare("SELECT * FROM events WHERE id = ?").get(a1.eventId!) as Record<string, unknown>;
    assert.equal(ev1.title, "用户投稿新赛事 Hack");
    assert.equal(ev1.manual_override, 1);
    assert.equal(ev1.cost, "free");
    assert.ok(ftsRow(db, a1.eventId!));
    const sub1 = db.prepare("SELECT status, event_id, reviewed_at, reviewer_note FROM submissions WHERE id = ?").get(sNew) as { status: string; event_id: number; reviewed_at: string; reviewer_note: string };
    assert.equal(sub1.status, "approved");
    assert.equal(sub1.event_id, a1.eventId);
    assert.equal(sub1.reviewed_at, ts);
    assert.equal(sub1.reviewer_note, "信息完整");
    const es1 = db.prepare("SELECT source_id, external_id FROM event_sources WHERE event_id = ?").all(a1.eventId!) as { source_id: string; external_id: string }[];
    assert.equal(es1.length, 1);
    assert.equal(es1[0].source_id, "manual");
    assert.equal(es1[0].external_id, `manual:submission:${sNew}`);
    // approving twice fails
    assert.equal(approveSubmission(db, sNew, { label: "admin" }, {}, now).ok, false);

    // --- approve → merge into existing event ---
    const a2 = approveSubmission(db, sMerge, { label: "admin" }, { merge_into_event_id: a1.eventId, reviewer_note: "合并" }, now);
    assert.equal(a2.ok, true, JSON.stringify(a2.errors));
    assert.equal(a2.merged, true);
    assert.equal(a2.eventId, a1.eventId);
    const es2 = db.prepare("SELECT source_id, external_id, is_active FROM event_sources WHERE event_id = ? ORDER BY id").all(a1.eventId!) as { source_id: string; external_id: string; is_active: number }[];
    assert.equal(es2.length, 2);
    assert.ok(es2.some((r) => r.external_id === `submission:${sMerge}`));
    assert.equal((db.prepare("SELECT event_id, status FROM submissions WHERE id = ?").get(sMerge) as { event_id: number; status: string }).status, "approved");
    assert.equal((db.prepare("SELECT event_id FROM submissions WHERE id = ?").get(sMerge) as { event_id: number }).event_id, a1.eventId);
    // the merged event remains the curated one; two source records now back it
    const evAfter = db.prepare("SELECT title, manual_override FROM events WHERE id = ?").get(a1.eventId!) as { title: string; manual_override: number };
    assert.equal(evAfter.title, "用户投稿新赛事 Hack");
    assert.equal(evAfter.manual_override, 1);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM event_sources WHERE event_id = ?").get(a1.eventId!) as { n: number }).n, 2);
    // merging into a non-existent event fails
    const sMerge2 = Number(ins.run("合并失败测试 Hack", "x", "https://example.org/fail-merge", null, "online", "", "", "", "", "", "", "", "", "x", null, "pending", ts).lastInsertRowid);
    assert.equal(approveSubmission(db, sMerge2, { label: "admin" }, { merge_into_event_id: 98765 }, now).ok, false);
    assert.equal((db.prepare("SELECT status FROM submissions WHERE id = ?").get(sMerge2) as { status: string }).status, "pending");

    // --- reject ---
    const r = rejectSubmission(db, sReject, "信息不足", now);
    assert.equal(r.ok, true);
    const sub3 = db.prepare("SELECT status, reviewed_at, reviewer_note FROM submissions WHERE id = ?").get(sReject) as { status: string; reviewed_at: string; reviewer_note: string };
    assert.equal(sub3.status, "rejected");
    assert.equal(sub3.reviewer_note, "信息不足");
    assert.equal(sub3.reviewed_at, ts);
    assert.equal(rejectSubmission(db, 99999, "x").ok, false);

    // --- reopen ---
    const ro = reopenSubmission(db, sReject);
    assert.equal(ro.ok, true);
    const sub4 = db.prepare("SELECT status, reviewed_at, reviewer_note FROM submissions WHERE id = ?").get(sReject) as { status: string; reviewed_at: string | null; reviewer_note: string | null };
    assert.equal(sub4.status, "pending");
    assert.equal(sub4.reviewed_at, null);

    // resolveEventRef: numeric id, "#id", slug
    assert.equal(resolveEventRef(db, a1.eventId!)?.id, a1.eventId);
    assert.equal(resolveEventRef(db, `#${a1.eventId}`)?.id, a1.eventId);
    assert.equal(resolveEventRef(db, a1.slug!)?.id, a1.eventId);
    assert.equal(resolveEventRef(db, "does-not-exist"), null);
  } finally {
    db.close();
    cleanup(p);
  }
});

test("requireAdmin: bootstrap mode (no admins), admin session, non-admin 403, anonymous 401, HACKDEX_ADMIN_OPEN", async () => {
  const p = tmpDb();
  process.env.HACKDEX_DB = p;
  const prevOpen = process.env.HACKDEX_ADMIN_OPEN;
  const prevSetup = process.env.ADMIN_SETUP_TOKEN;
  delete process.env.HACKDEX_ADMIN_OPEN;
  process.env.ADMIN_SETUP_TOKEN = "setup-token-123456";
  const db = openDb();
  try {
    const { requireAdmin, pendingCounts } = await import("../src/lib/adminAuth");
    const { registerUser, SESSION_COOKIE } = await import("../src/lib/auth");

    const req = (cookie?: string) => new Request("http://localhost/api/admin/overview", { headers: cookie ? { cookie } : {} });

    // 1) no users at all → bootstrap allowed (backward compatible local model)
    const boot = requireAdmin(req());
    assert.equal(boot.ok, true);
    if (boot.ok) assert.equal(boot.mode, "bootstrap");

    // 2) first account becomes admin with ADMIN_SETUP_TOKEN
    const admin = registerUser(db, { handle: "boss_admin", email: "boss@example.com", password: "password123", admin_setup_token: "setup-token-123456" });
    assert.equal(admin.ok, true, admin.error);
    assert.equal(admin.user?.role, "admin");
    assert.ok(admin.token);

    const normal = registerUser(db, { handle: "normal_user", email: "user@example.com", password: "password123" });
    assert.equal(normal.ok, true, normal.error);
    assert.equal(normal.user?.role, "user");

    // 3) anonymous request now rejected with 401 (an admin exists)
    const anon = requireAdmin(req());
    assert.equal(anon.ok, false);
    if (!anon.ok) assert.equal(anon.status, 401);

    // 4) signed-in non-admin → 403
    const asUser = requireAdmin(req(`${SESSION_COOKIE}=${normal.token}`));
    assert.equal(asUser.ok, false);
    if (!asUser.ok) assert.equal(asUser.status, 403);

    // 5) signed-in admin → ok (cookie or bearer)
    const asAdmin = requireAdmin(req(`${SESSION_COOKIE}=${admin.token}`));
    assert.equal(asAdmin.ok, true);
    if (asAdmin.ok) {
      assert.equal(asAdmin.mode, "admin");
      assert.equal(asAdmin.actorLabel, "boss_admin");
      assert.equal(asAdmin.user?.id, admin.user!.id);
    }
    const viaBearer = requireAdmin(new Request("http://localhost/api/admin/overview", { headers: { authorization: `Bearer ${normal.token}` } }));
    assert.equal(viaBearer.ok, false);

    // 6) HACKDEX_ADMIN_OPEN=1 opens without auth (local dev)
    process.env.HACKDEX_ADMIN_OPEN = "1";
    const open = requireAdmin(req());
    assert.equal(open.ok, true);
    if (open.ok) assert.equal(open.mode, "open");

    // pendingCounts doesn't throw on an empty schema
    const pc = pendingCounts(db);
    assert.equal(pc.total, 0);
  } finally {
    db.close();
    // getDb() caches a process-wide connection in globalThis; release it before deleting the temp file.
    const g = globalThis as unknown as { __hackdexDb?: { path: string; db: { close: () => void } } };
    if (g.__hackdexDb && g.__hackdexDb.path === p) {
      try {
        g.__hackdexDb.db.close();
      } catch {
        /* ignore */
      }
      g.__hackdexDb = undefined;
    }
    if (prevOpen === undefined) delete process.env.HACKDEX_ADMIN_OPEN;
    else process.env.HACKDEX_ADMIN_OPEN = prevOpen;
    if (prevSetup === undefined) delete process.env.ADMIN_SETUP_TOKEN;
    else process.env.ADMIN_SETUP_TOKEN = prevSetup;
    cleanup(p);
  }
});

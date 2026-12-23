import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { createApiKey, verifyApiKey, listApiKeys, revokeApiKey, hashApiKey, generateApiKey } from "../src/lib/apiKeys";
import { checkRateLimit, RATE_TIERS, clientIp, utcDay, checkMemoryLimit } from "../src/lib/rateLimit";

// ---------------------------------------------------------------------------
// Temp DB seeding (isolated from the ingest database)
// ---------------------------------------------------------------------------

const TMP = path.join(process.cwd(), "data", `test-api-v1-${process.pid}-${Date.now()}.db`);
process.env.HACKDEX_DB = TMP;

let seeded: Promise<{ db: import("node:sqlite").DatabaseSync; now: Date }> | null = null;

function seed(): Promise<{ db: import("node:sqlite").DatabaseSync; now: Date }> {
  if (!seeded) seeded = seedOnce();
  return seeded;
}

async function seedOnce(): Promise<{ db: import("node:sqlite").DatabaseSync; now: Date }> {
  const { openDb } = await import("../src/lib/db");
  const { insertEvent, indexEventFts, registerSources } = await import("../src/lib/ingest/pipeline");
  const { mergeAttached } = await import("../src/lib/ingest/merge");
  const { finalizeRecord } = await import("../src/lib/ingest/normalize");
  const db = openDb();
  registerSources(db);
  // "Now" is pinned close to the real clock so route handlers (which use new Date()) see live events.
  const now = new Date();
  const nowIsoStr = now.toISOString();
  const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const base = { sourceId: "devpost", externalId: "x", sourceUrl: "https://x.devpost.com", organizer: "Acme", verifiedAt: nowIsoStr };
  const mkRec = (id: string, title: string, extra: Record<string, unknown>) =>
    finalizeRecord(
      {
        ...base,
        externalId: id,
        title,
        startDate: inDays(10),
        endDate: inDays(12),
        regDeadline: `${inDays(5)}T00:00:00Z`,
        mode: "online",
        ...extra,
      },
      now,
    );
  const records = [
    mkRec("1", "Shanghai AI Agent Hackathon", { cityZh: "上海", cityEn: "Shanghai", country: "中国", countryCode: "CN", continent: "asia", categories: ["ai"], prizeRaw: "总奖池 20 万元", prizeAmount: 200000, prizeCurrency: "CNY", prizeCny: 200000, fee: { cost: "free", amount: null, currency: null, cny: null, perTeam: false, evidence: "free to enter" } }),
    mkRec("2", "Global Web3 Builders Sprint", { categories: ["web3"], prizeRaw: "$10,000", prizeAmount: 10000, prizeCurrency: "USD", prizeCny: 72000, fee: { cost: "paid", amount: 20, currency: "USD", cny: 144, perTeam: true, evidence: "$20 per team" } }),
    mkRec("3", "雾客松 重庆跨年 AI 黑客松", { cityZh: "重庆", cityEn: "Chongqing", country: "中国", countryCode: "CN", continent: "asia", locale: "zh", categories: ["ai"] }),
  ];
  for (const rec of records) {
    const merged = mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]);
    const id = insertEvent(db, merged, rec.title, rec.externalId, nowIsoStr);
    indexEventFts(db, id);
  }
  // Source records for the first event, to exercise `sources` and `source_records`.
  const first = db.prepare("SELECT id FROM events WHERE title = ?").get("Shanghai AI Agent Hackathon") as { id: number };
  const insSrc = db.prepare(
    `INSERT INTO event_sources (event_id, source_id, external_id, source_url, apply_url, title, raw_hash, extracted_json, confidence, first_seen_at, last_seen_at, last_changed_at)
     VALUES (?, ?, ?, ?, NULL, 'Shanghai AI Agent Hackathon', ?, '{}', ?, ?, ?, ?)`,
  );
  insSrc.run(first.id, "devpost", "dp-1", "https://devpost.com/software/shanghai", "h1", 0.9, nowIsoStr, nowIsoStr, nowIsoStr);
  insSrc.run(first.id, "mlh", "mlh-1", "https://mlh.io/e/shanghai", "h2", 0.8, nowIsoStr, nowIsoStr, nowIsoStr);
  db.prepare("UPDATE events SET source_count = 2 WHERE id = ?").run(first.id);
  db.prepare("INSERT INTO event_changes (event_id, field, old_value, new_value, created_at) VALUES (?, 'reg_deadline', '2027-01-01', '2027-01-05', ?)").run(first.id, nowIsoStr);
  return { db, now };
}

test.after(async () => {
  if (seeded) {
    try {
      (await seeded).db.close();
    } catch {
      /* ignore */
    }
  }
  // Route handlers reach the DB through the process-wide singleton in src/lib/db.ts.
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

// ---------------------------------------------------------------------------
// API keys library
// ---------------------------------------------------------------------------

test("apiKeys: create / verify / list / revoke, hash-only storage", async () => {
  const { db } = await seed();
  const { key, record } = createApiKey(db, { label: "ci bot", email: "BOT@example.com" });
  assert.match(key, /^hd_live_[0-9a-f]{64}$/);
  assert.equal(record.tier, "free");
  assert.equal(record.email, "bot@example.com");
  assert.equal(record.label, "ci bot");
  assert.equal(record.prefix, key.slice(0, "hd_live_".length + 8));

  // Raw key is never stored; the hash is.
  const row = db.prepare("SELECT key_hash FROM api_keys WHERE id = ?").get(record.id) as { key_hash: string };
  assert.equal(row.key_hash, hashApiKey(key));
  assert.notEqual(row.key_hash, key);
  const serialized = JSON.stringify(listApiKeys(db));
  assert.ok(!serialized.includes(key), "listing must not contain the raw key");
  assert.ok(!serialized.includes(row.key_hash), "listing must not contain the hash");

  assert.equal(verifyApiKey(db, "hd_live_deadbeef"), null);
  assert.equal(verifyApiKey(db, null), null);
  const verified = verifyApiKey(db, key);
  assert.ok(verified && verified.id === record.id);
  assert.ok(verified!.last_used_at);

  assert.equal(revokeApiKey(db, record.id), true);
  assert.equal(revokeApiKey(db, record.id), false, "revoking twice is a no-op");
  assert.equal(verifyApiKey(db, key), null, "revoked key no longer verifies");
  assert.equal(listApiKeys(db).some((k) => k.id === record.id), false);
  assert.equal(listApiKeys(db, { includeRevoked: true }).some((k) => k.id === record.id && k.revoked_at !== null), true);
  assert.equal(generateApiKey().length, "hd_live_".length + 64);
});

// ---------------------------------------------------------------------------
// Rate limiter
// ---------------------------------------------------------------------------

test("rateLimit: tiers, minute window, persisted daily counter, clientIp", async () => {
  const { db, now } = await seed();
  assert.deepEqual(
    [RATE_TIERS.anonymous.perMinute, RATE_TIERS.anonymous.perDay, RATE_TIERS.free.perMinute, RATE_TIERS.free.perDay, RATE_TIERS.partner.perMinute, RATE_TIERS.partner.perDay],
    [60, 1000, 120, 5000, 600, 50000],
  );
  // Use a tiny custom tier to exercise the daily window deterministically.
  const tiny = { name: "anonymous" as const, perMinute: 100, perDay: 2, label: "test" };
  const subject = `test:${Date.now()}`;
  const fixed = new Date("2026-12-23T10:00:00Z");
  const a = checkRateLimit(db, subject, tiny, fixed);
  assert.equal(a.ok, true);
  assert.equal(a.remaining, 1);
  assert.equal(a.limit, 2);
  const b = checkRateLimit(db, subject, tiny, new Date("2026-12-23T10:00:10Z"));
  assert.equal(b.ok, true);
  assert.equal(b.remaining, 0);
  const c = checkRateLimit(db, subject, tiny, new Date("2026-12-23T10:00:20Z"));
  assert.equal(c.ok, false);
  assert.equal(c.scope, "day");
  assert.ok(c.retryAfterSeconds > 0);
  const stored = db.prepare("SELECT count FROM api_usage_daily WHERE day = ? AND subject = ?").get("2026-12-23", subject) as { count: number };
  assert.equal(stored.count, 3);
  // A new UTC day gets a fresh counter.
  const d = checkRateLimit(db, subject, tiny, new Date("2026-12-24T00:00:01Z"));
  assert.equal(d.ok, true);
  assert.equal(utcDay(fixed), "2026-12-23");

  // Minute window: 61 anonymous requests in the same minute → 61st is rejected.
  const ipSubject = `ip:198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  let last;
  for (let i = 0; i < 61; i++) last = checkRateLimit(db, ipSubject, RATE_TIERS.anonymous, new Date(Date.now()));
  assert.equal(last!.ok, false);
  assert.equal(last!.scope, "minute");
  assert.equal(last!.remaining, 0);
  assert.equal(last!.limit, 60);

  // Memory limiter used for key creation.
  const mKey = `mem:${Date.now()}`;
  for (let i = 0; i < 5; i++) assert.equal(checkMemoryLimit(mKey, 5, 3600_000).ok, true);
  const blocked = checkMemoryLimit(mKey, 5, 3600_000);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSeconds > 0);

  // IP extraction precedence and normalisation.
  const mk = (h: Record<string, string>) => new Request("http://x/", { headers: h });
  assert.equal(clientIp(mk({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })), "1.2.3.4");
  assert.equal(clientIp(mk({ "x-forwarded-for": "5.6.7.8:5678" })), "5.6.7.8");
  assert.equal(clientIp(mk({ "x-forwarded-for": "[2001:db8::1]:443" })), "2001:db8::1");
  assert.equal(clientIp(mk({ "cf-connecting-ip": "9.9.9.9", "x-real-ip": "7.7.7.7" })), "9.9.9.9");
  assert.equal(clientIp(mk({ "x-real-ip": "7.7.7.7" })), "7.7.7.7");
  assert.equal(clientIp(mk({})), "unknown");
  void now;
});

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

test("GET /api/v1/events: envelope, fee object, rate limit headers, CORS, caching", async () => {
  const { GET } = await import("../src/app/api/v1/events/route");
  const res = await GET(new Request("http://localhost/api/v1/events?q=agent&category=ai&page_size=10", { headers: { "x-forwarded-for": "203.0.113.5" } }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.match(res.headers.get("Access-Control-Allow-Headers") ?? "", /X-API-Key/);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=60, s-maxage=120");
  assert.equal(res.headers.get("X-RateLimit-Policy"), "anonymous; 60/min; 1000/day");
  assert.equal(res.headers.get("X-RateLimit-Tier"), "anonymous");
  assert.equal(res.headers.get("X-RateLimit-Limit"), "60");
  assert.equal(Number(res.headers.get("X-RateLimit-Remaining")), 59);
  assert.ok(res.headers.get("X-RateLimit-Reset"));
  const body = (await res.json()) as {
    api_version: string;
    query: Record<string, unknown>;
    total: number;
    pages: number;
    page: number;
    page_size: number;
    took_ms: number;
    generated_at: string;
    items: { slug: string; url: string; fee: { cost: string } | null; sources: string[]; [k: string]: unknown }[];
  };
  assert.equal(body.api_version, "1.0");
  assert.ok(body.total >= 1);
  assert.equal(body.page_size, 10);
  const slug = body.items[0].slug;
  assert.match(String(slug), /shanghai-ai-agent/);
  assert.equal((body.items[0].fee as { cost: string }).cost, "free");
  assert.equal(body.items[0].url, `/events/${slug}`);
  assert.ok("reg_deadline" in body.items[0]);
  assert.ok("categories" in body.items[0]);
  assert.ok("sources" in body.items[0]);
  assert.ok("prize_cny" in body.items[0]);
  assert.ok("quality_score" in body.items[0]);
  assert.ok(Array.isArray(body.items[0].sources));

  // Buying a key raises the tier and limits.
  const { POST } = await import("../src/app/api/v1/keys/route");
  const created = await POST(
    new Request("http://localhost/api/v1/keys", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.99" },
      body: JSON.stringify({ label: "test", email: "a@b.co" }),
    }),
  );
  assert.equal(created.status, 201);
  const keyBody = (await created.json()) as { ok: boolean; key: string; tier: string; limits: { per_minute: number; per_day: number }; note: string };
  assert.equal(keyBody.ok, true);
  assert.match(keyBody.key, /^hd_live_/);
  assert.equal(keyBody.tier, "free");
  assert.equal(keyBody.limits.per_minute, 120);
  assert.equal(keyBody.limits.per_day, 5000);
  assert.match(keyBody.note, /shown again/);

  const res2 = await GET(new Request("http://localhost/api/v1/events?limit=2", { headers: { "x-api-key": keyBody.key, "x-forwarded-for": "203.0.113.5" } }));
  assert.equal(res2.status, 200);
  assert.equal(res2.headers.get("X-RateLimit-Tier"), "free");
  assert.equal(res2.headers.get("X-RateLimit-Limit"), "120");
  assert.equal(res2.headers.get("X-RateLimit-Policy"), "free-key; 120/min; 5000/day");

  // Invalid key falls back to anonymous tier.
  const res3 = await GET(new Request("http://localhost/api/v1/events", { headers: { "x-api-key": "hd_live_nope", "x-forwarded-for": "203.0.113.5" } }));
  assert.equal(res3.headers.get("X-RateLimit-Tier"), "anonymous");

  // Authentication via Authorization: Bearer is accepted too.
  const res4 = await GET(new Request("http://localhost/api/v1/events", { headers: { authorization: `Bearer ${keyBody.key}` } }));
  assert.equal(res4.headers.get("X-RateLimit-Tier"), "free");
});

test("GET /api/v1/events: returns 429 with Retry-After once the minute window is exhausted", async () => {
  const { GET } = await import("../src/app/api/v1/events/route");
  const ip = "198.51.100.42";
  let status = 0;
  let lastRes: Response | null = null;
  for (let i = 0; i < 61; i++) {
    lastRes = await GET(new Request("http://localhost/api/v1/events?limit=1", { headers: { "x-forwarded-for": ip } }));
    status = lastRes.status;
    if (status === 429) break;
  }
  assert.equal(status, 429);
  const body = (await lastRes!.json()) as { error: string; retry_after_seconds: number };
  assert.equal(body.error, "rate_limited");
  assert.ok(body.retry_after_seconds >= 1);
  assert.ok(Number(lastRes!.headers.get("Retry-After")) >= 1);
  assert.equal(lastRes!.headers.get("X-RateLimit-Remaining"), "0");
});

test("GET /api/v1/events/[slug]: detail with source_records, provenance, changes; 404 otherwise", async () => {
  const { GET } = await import("../src/app/api/v1/events/[slug]/route");
  const { db } = await seed();
  const seededRow = db.prepare("SELECT slug FROM events WHERE title = ?").get("Shanghai AI Agent Hackathon") as { slug: string };
  const slug = seededRow.slug;
  const ok = await GET(new Request(`http://localhost/api/v1/events/${slug}`), { params: Promise.resolve({ slug }) });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as {
    api_version: string;
    slug: string;
    fee: { cost: string } | null;
    sources: string[];
    source_records: { source: string }[];
    field_sources: Record<string, string>;
    field_confidence: Record<string, number>;
    changes: { field: string; old_value: string; new_value: string }[];
    url: string;
  };
  assert.equal(body.api_version, "1.0");
  assert.equal(body.slug, slug);
  assert.equal(body.fee?.cost, "free");
  assert.ok(body.sources.includes("devpost"));
  assert.ok(body.source_records.some((s) => s.source === "mlh"));
  assert.equal(typeof body.field_sources, "object");
  assert.equal(typeof body.field_confidence, "object");
  assert.equal(body.changes.length, 1);
  assert.equal(body.changes[0].field, "reg_deadline");
  assert.equal(body.url, `/events/${slug}`);
  assert.equal(ok.headers.get("X-RateLimit-Limit"), "60");

  const missing = await GET(new Request("http://localhost/api/v1/events/nope"), { params: Promise.resolve({ slug: "nope" }) });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "not_found" });
  assert.equal(missing.headers.get("Access-Control-Allow-Origin"), "*");
});

test("GET /api/v1/hackathons/closing: deadline window, sorting, filters, limit", async () => {
  const { GET } = await import("../src/app/api/v1/hackathons/closing/route");
  const res = await GET(new Request("http://localhost/api/v1/hackathons/closing?days=14&limit=50"));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { api_version: string; days: number; total: number; items: { slug: string; reg_deadline: string | null }[] };
  assert.equal(body.api_version, "1.0");
  assert.equal(body.days, 14);
  assert.ok(body.total >= 1);
  // Sorted by deadline ascending.
  const deadlines = body.items.map((i) => Date.parse(i.reg_deadline ?? ""));
  const sorted = [...deadlines].sort((a, b) => a - b);
  assert.deepEqual(deadlines, sorted);

  // Window of 1 day excludes events 5 days out.
  const narrow = await GET(new Request("http://localhost/api/v1/hackathons/closing?days=1"));
  const narrowBody = (await narrow.json()) as { total: number };
  assert.equal(narrowBody.total, 0);

  // Category filter.
  const web3 = await GET(new Request("http://localhost/api/v1/hackathons/closing?days=14&category=web3"));
  const web3Body = (await web3.json()) as { total: number; items: { slug: string }[] };
  assert.equal(web3Body.total, 1);
  assert.match(web3Body.items[0].slug, /web3-builders-sprint/);

  // Mode filter that matches nothing.
  const offline = await GET(new Request("http://localhost/api/v1/hackathons/closing?days=14&mode=offline"));
  assert.equal(((await offline.json()) as { total: number }).total, 0);

  // Limit is respected.
  const limited = await GET(new Request("http://localhost/api/v1/hackathons/closing?days=14&limit=1"));
  const limitedBody = (await limited.json()) as { total: number; returned: number; items: unknown[] };
  assert.equal(limitedBody.items.length, 1);
  assert.equal(limitedBody.returned, 1);
  assert.ok(limitedBody.total >= 2);
});

test("keys routes: list, owner-scoped revoke, 401 without key, per-IP creation quota", async () => {
  const keysRoute = await import("../src/app/api/v1/keys/route");
  const { DELETE } = await import("../src/app/api/v1/keys/[id]/route");

  // Unauthenticated listing is rejected.
  const unauth = await keysRoute.GET(new Request("http://localhost/api/v1/keys"));
  assert.equal(unauth.status, 401);
  assert.equal(((await unauth.json()) as { error: string }).error, "unauthorized");

  // Two keys under the same e-mail; a third under another e-mail.
  const mk = (ip: string, body: Record<string, unknown>) =>
    keysRoute.POST(new Request("http://localhost/api/v1/keys", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
  const k1 = (await (await mk("192.0.2.10", { email: "owner@example.com", label: "one" })).json()) as { key: string; id: number };
  const k2 = (await (await mk("192.0.2.11", { email: "owner@example.com", label: "two" })).json()) as { key: string; id: number };
  const kOther = (await (await mk("192.0.2.12", { email: "other@example.com" })).json()) as { key: string; id: number };

  const list = await keysRoute.GET(new Request("http://localhost/api/v1/keys", { headers: { "x-api-key": k1.key } }));
  assert.equal(list.status, 200);
  const listBody = (await list.json()) as { keys: { id: number; prefix: string; label: string | null; tier: string; current: boolean }[]; limits: { per_minute: number; per_day: number } };
  assert.deepEqual(listBody.keys.map((k) => k.id).sort(), [k1.id, k2.id].sort());
  assert.equal(listBody.limits.per_day, 5000);
  assert.ok(listBody.keys.every((k) => !("key" in k) && !("key_hash" in k)));
  assert.equal(listBody.keys.find((k) => k.id === k1.id)?.current, true);

  // Cannot revoke someone else's key.
  const foreign = await DELETE(new Request(`http://localhost/api/v1/keys/${kOther.id}`, { method: "DELETE", headers: { "x-api-key": k1.key } }), { params: Promise.resolve({ id: String(kOther.id) }) });
  assert.equal(foreign.status, 404);

  // No key → 401.
  const noKey = await DELETE(new Request(`http://localhost/api/v1/keys/${k1.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: String(k1.id) }) });
  assert.equal(noKey.status, 401);

  // Revoke own key (owner-scoped: k2 can revoke k1).
  const rev = await DELETE(new Request(`http://localhost/api/v1/keys/${k1.id}`, { method: "DELETE", headers: { "authorization": `Bearer ${k2.key}` } }), { params: Promise.resolve({ id: String(k1.id) }) });
  assert.equal(rev.status, 200);
  const revBody = (await rev.json()) as { ok: boolean; revoked: boolean };
  assert.equal(revBody.ok, true);
  assert.equal(revBody.revoked, true);

  // Revoked key is no longer accepted.
  const after = await keysRoute.GET(new Request("http://localhost/api/v1/keys", { headers: { "x-api-key": k1.key } }));
  assert.equal(after.status, 401);

  // Creation quota: 5 per IP per hour, 6th → 429.
  const ip = "192.0.2.200";
  for (let i = 0; i < 5; i++) {
    const r = await mk(ip, {});
    assert.equal(r.status, 201);
  }
  const sixth = await mk(ip, {});
  assert.equal(sixth.status, 429);
  assert.equal(((await sixth.json()) as { error: string }).error, "rate_limited");
  assert.ok(Number(sixth.headers.get("Retry-After")) > 0);

  // Invalid JSON → 400.
  const bad = await keysRoute.POST(new Request("http://localhost/api/v1/keys", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.201" }, body: "{oops" }));
  assert.equal(bad.status, 400);
});

test("GET /api/v1/openapi.json: valid OpenAPI 3.1 document covering all v1 endpoints", async () => {
  const { GET } = await import("../src/app/api/v1/openapi.json/route");
  const res = GET();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type") ?? "", /application\/json/);
  const doc = JSON.parse(await res.text()) as { openapi: string; info: { title: string; license: { name: string } }; paths: Record<string, Record<string, unknown>>; components: { schemas: Record<string, unknown> } };
  assert.equal(doc.openapi, "3.1.0");
  assert.equal(doc.info.license.name, "MIT");
  for (const p of ["/events", "/events/{slug}", "/hackathons/closing", "/keys", "/keys/{id}", "/api/feeds/{kind}", "/api/feeds/changes", "/api/feeds/saved/{token}/{kind}"]) {
    assert.ok(p in doc.paths, `openapi.json missing path ${p}`);
  }
  assert.ok(doc.paths["/events"].get);
  assert.ok(doc.paths["/events/{slug}"].get);
  assert.ok(doc.paths["/keys"].post);
  assert.ok(doc.paths["/keys/{id}"].delete);
  assert.ok(doc.components.schemas.EventItem);
  assert.ok(doc.components.schemas.Error);
});

test("OPTIONS preflight returns CORS headers", async () => {
  const { OPTIONS } = await import("../src/app/api/v1/events/route");
  const res = OPTIONS();
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.match(res.headers.get("Access-Control-Allow-Methods") ?? "", /GET/);
});

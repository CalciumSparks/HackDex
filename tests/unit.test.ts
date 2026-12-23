import { test } from "node:test";
import assert from "node:assert/strict";

import { parsePrizeText, sumUnstopPrizes, toCny, formatCny } from "../src/lib/money";
import { parseDevpostPeriod, parseMlhRange, formatDateRangeZh } from "../src/lib/dates";
import { parseDate, toDateOnly } from "../src/lib/dates";
import { titleTokens, scorePair, prepare, eligibleForAutoMerge, isReviewWorthy, bigramDice, slugify, normalizeTitle } from "../src/lib/dedupe";
import { resolveLocation, countryByCode } from "../src/lib/geo";
import { computeStatus, isLiveStatus } from "../src/lib/status";
import { buildFtsQuery, segmentQuery, parseSearchParams, queryToParams, DEFAULT_QUERY, searchEvents } from "../src/lib/search";
import { finalizeRecord, inferTeam, inferEligibility, cleanText } from "../src/lib/ingest/normalize";
import { parseFeed } from "../src/lib/ingest/sources/dorahacks";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

test("parsePrizeText: Devpost span markup + currency prefixes", () => {
  const usd = parsePrizeText("$<span data-currency-value>120,000</span>");
  assert.equal(usd.amount, 120000);
  assert.equal(usd.currency, "USD");
  assert.equal(usd.cny, 864000);

  const cad = parsePrizeText("$CAD <span data-currency-value>1,050</span>");
  assert.equal(cad.amount, 1050);
  assert.equal(cad.currency, "CAD");

  const inr = parsePrizeText("₹ <span data-currency-value>100,000</span>");
  assert.equal(inr.currency, "INR");
  assert.equal(inr.amount, 100000);

  const eur = parsePrizeText("€<span data-currency-value>500</span>");
  assert.equal(eur.currency, "EUR");

  const zero = parsePrizeText("$<span data-currency-value>0</span>");
  assert.equal(zero.amount, 0);
  assert.equal(zero.cny, 0);
});

test("parsePrizeText: Chinese prize blurbs", () => {
  const a = parsePrizeText("总奖池超 20 万元");
  assert.equal(a.amount, 200000);
  assert.equal(a.currency, "CNY");
  assert.equal(a.cny, 200000);

  const b = parsePrizeText("2.9万元");
  assert.equal(b.amount, 29000);

  const c = parsePrizeText("总奖金10万元现金（主办海报；报名表未写金额）");
  assert.equal(c.amount, 100000);

  // Sum of rank tiers when no pool total is declared
  const d = parsePrizeText("第一名 ¥8000，第二名 ¥5000，第三名 ¥3000");
  assert.equal(d.amount, 16000);
  assert.equal(d.currency, "CNY");

  // Non-cash-only text → no amount
  const e = parsePrizeText("全球名校学社荣誉证书、企业孵化机会");
  assert.equal(e.amount, null);
  assert.equal(e.cny, null);

  // USDT with k suffix
  const f = parsePrizeText("现金：冲刺结束获 $150K，下一里程碑再承诺 $250K");
  assert.equal(f.currency, "USD");
  assert.equal(f.amount, 150000);
});

test("parsePrizeText: pool total wins over tier breakdown; picks larger currency-safe amount", () => {
  const p = parsePrizeText("总奖池 10,000 USDT。分项：PayFi & RWA 3,000 USDT；Longevity 3,000 USDT；Privacy 3,000 USDT");
  assert.equal(p.currency, "USDT");
  assert.equal(p.amount, 10000);

  const q = parsePrizeText("总奖池 ¥100,000；冠军 ¥30,000，亚军 ¥20,000，季军 ¥10,000");
  assert.equal(q.amount, 100000);
  assert.equal(q.currency, "CNY");
});

test("sumUnstopPrizes: adds cash prizes only, ignores in-kind", () => {
  const r = sumUnstopPrizes([
    { cash: 50000, currencyCode: "INR", prize_type: "cash" },
    { cash: 30000, currencyCode: "INR", prize_type: "cash" },
    { cash: null, currencyCode: "INR", prize_type: "kind", others: "Swag" },
  ]);
  assert.equal(r.amount, 80000);
  assert.equal(r.currency, "INR");
  assert.equal(toCny(80000, "INR"), Math.round(80000 * 0.086));
  assert.equal(sumUnstopPrizes([{ cash: null, prize_type: "kind" }]).amount, null);
});

test("formatCny", () => {
  assert.equal(formatCny(200000), "20 万");
  assert.equal(formatCny(29000), "2.9 万");
  assert.equal(formatCny(3500), "3,500");
  assert.equal(formatCny(null), "");
});

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

test("parseDevpostPeriod handles all four observed formats", () => {
  assert.deepEqual(parseDevpostPeriod("Oct 27 - Dec 22, 2026"), { start: "2026-10-27", end: "2026-12-22" });
  assert.deepEqual(parseDevpostPeriod("Nov 11, 2026 - Jan 11, 2027"), { start: "2026-11-11", end: "2027-01-11" });
  assert.deepEqual(parseDevpostPeriod("Dec 20 - 27, 2026"), { start: "2026-12-20", end: "2026-12-27" });
  assert.deepEqual(parseDevpostPeriod("Dec 31, 2026"), { start: "2026-12-31", end: "2026-12-31" });
  assert.equal(parseDevpostPeriod("not a date"), null);
});

test("parseMlhRange", () => {
  assert.deepEqual(parseMlhRange("Jan 8 – 9, 2027"), { start: "2027-01-08", end: "2027-01-09" });
  assert.deepEqual(parseMlhRange("Jan 29 – 31, 2027"), { start: "2027-01-29", end: "2027-01-31" });
});

test("formatDateRangeZh collapses same-month and same-year ranges", () => {
  assert.equal(formatDateRangeZh("2027-01-22", "2027-01-24"), "2027年1月22日 – 24日");
  assert.equal(formatDateRangeZh("2026-12-30", "2027-01-02"), "2026年12月30日 – 2027年1月2日");
  assert.equal(formatDateRangeZh("2027-02-05", "2027-02-05"), "2027年2月5日");
  assert.equal(formatDateRangeZh(null, null), "时间待定");
});

test("date normalisation", () => {
  assert.equal(toDateOnly("2026-12-22T15:59:59.000Z"), "2026-12-22");
  assert.equal(parseDate("garbage"), null);
});

// ---------------------------------------------------------------------------
// Status machine
// ---------------------------------------------------------------------------

test("computeStatus derives state from timestamps at query time", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  // reg deadline in 1.5 days → closing_soon
  assert.equal(computeStatus({ start_date: "2027-01-10", end_date: "2027-01-12", reg_deadline: "2026-12-24T00:00:00Z" }, now).status, "closing_soon");
  // reg deadline in 10 days → open
  assert.equal(computeStatus({ start_date: "2027-01-10", end_date: "2027-01-12", reg_deadline: "2027-01-01T00:00:00Z" }, now).status, "open");
  // started & not ended → ongoing (even though reg deadline passed)
  assert.equal(computeStatus({ start_date: "2026-12-20", end_date: "2026-12-28", reg_deadline: "2026-12-18T00:00:00Z" }, now).status, "ongoing");
  // ended
  assert.equal(computeStatus({ start_date: "2026-12-01", end_date: "2026-12-05", reg_deadline: "2026-11-20T00:00:00Z" }, now).status, "ended");
  // registration closed but event in the future
  assert.equal(computeStatus({ start_date: "2027-01-10", end_date: "2027-01-12", reg_deadline: "2026-12-10T00:00:00Z" }, now).status, "closed");
  // future registration opening
  assert.equal(computeStatus({ start_date: "2027-03-01", end_date: "2027-03-02", reg_start_at: "2027-01-15T00:00:00Z", reg_deadline: "2027-02-20T00:00:00Z" }, now).status, "upcoming");
  // no dates at all
  assert.equal(computeStatus({}, now).status, "unknown");
  assert.equal(isLiveStatus("closed"), false);
  assert.equal(isLiveStatus("open"), true);
});

// ---------------------------------------------------------------------------
// Dedupe
// ---------------------------------------------------------------------------

const mk = (title: string, organizer: string | null, start: string | null, end: string | null, url: string | null = null, cc = "US", mode = "offline") =>
  prepare({ id: 0, title, organizer, start_date: start, end_date: end, city_en: null, country_code: cc, official_url: url, apply_url: url, mode });

test("title tokens strip editions and generic words", () => {
  const t = titleTokens("DragonHacks 2027: Fire and Ice");
  assert.equal(t.base, "dragonhack");
  assert.ok(t.editions.includes("2027"));
  const t2 = titleTokens("SKYVEX'27");
  assert.equal(t2.base, "skyvex");
  assert.ok(t2.editions.includes("27"));
  const t3 = titleTokens("Innerve 11.0");
  assert.equal(t3.base, "innerve");
  assert.ok(t3.editions.includes("11"));
});

test("same event across sources scores high and is auto-merge eligible", () => {
  const a = mk("Hoya Hacks 2027", "Georgetown", "2027-01-22", "2027-01-24", "https://hoyahacks2027.devpost.com", "US");
  const b = mk("Hoya Hacks", "Georgetown University", "2027-01-22", "2027-01-24", "https://www.hoyahacks.com/", "US");
  const s = scorePair(a, b);
  assert.ok(s.total >= 0.9, `expected >=0.9, got ${s.total}`);
  assert.ok(eligibleForAutoMerge({ total: s.total, titleScore: s.titleScore, reasons: s.reasons }));
});

test("different events with shared brand prefix are NOT merged", () => {
  const a = mk("checkpoint x lineage — unfinished business", "Checkpoint", "2026-12-21", "2026-12-27");
  const b = mk("checkpoint 1 — games for good", "Checkpoint", "2027-01-08", "2027-01-10");
  const s = scorePair(a, b);
  assert.ok(s.titleScore < 0.6, `title score too high: ${s.titleScore}`);
  assert.equal(eligibleForAutoMerge({ total: s.total, titleScore: s.titleScore, reasons: s.reasons }) && s.titleScore >= 0.9, false);
});

test("generic-word lookalikes are rejected ('LyfeHacks' vs 'FemmeHacks', 'nwHacks' vs 'hack55')", () => {
  for (const [x, y] of [["LyfeHacks 2027", "FemmeHacks 2027"], ["nwHacks 2027", "hack55"], ["HenHacks 2027", "BisonHacks 2027"], ["HackTheCure", "HackTheFuture Hackathon"]]) {
    const s = scorePair(mk(x, null, "2027-01-10", "2027-01-11"), mk(y, null, "2027-01-10", "2027-01-12"));
    assert.ok(!isReviewWorthy(s), `${x} vs ${y} should not be review-worthy (score ${s.total.toFixed(2)})`);
  }
});

test("edition conflict blocks auto-merge: 'Hack XX 2026' vs 'Hack XX 2027'", () => {
  const a = mk("CodeStorm 2026", "Org", "2026-12-09", "2026-12-10");
  const b = mk("CodeStorm 2027", "Org", "2027-12-09", "2027-12-10");
  const s = scorePair(a, b);
  assert.ok(s.reasons.includes("edition-mismatch"));
  assert.equal(eligibleForAutoMerge({ total: s.total, titleScore: s.titleScore, reasons: s.reasons }), false);
});

test("Chinese titles: bigram similarity matches 雾客松 variants and ignores generic 黑客松 overlap", () => {
  const a = mk("雾客松 WAKEATHON 2027 · 重庆跨年 AI 黑客松", "极客Dao", "2027-01-22", "2027-01-24", null, "CN");
  const b = mk("雾客松 2027（WAKEATHON）重庆跨年 AI 黑客松", "BuilderX", "2027-01-22", "2027-01-24", null, "CN");
  const s = scorePair(a, b);
  assert.ok(s.titleScore >= 0.9, `expected high title score, got ${s.titleScore} (${s.reasons.join(",")})`);
  assert.ok(eligibleForAutoMerge({ total: s.total, titleScore: s.titleScore, reasons: s.reasons }));

  // Two different Chinese hackathons that only share generic words must not match
  const c = mk("初焰·钠宙｜钠电 × AIDC 线上黑客松 Season 01", "x", "2026-10-13", "2026-10-20", null, "CN");
  const d = mk("Build on SGLang 线上黑客松", "y", "2027-01-11", "2027-01-17", null, "CN");
  const s2 = scorePair(c, d);
  assert.ok(!isReviewWorthy(s2), `generic CJK overlap produced review candidate: ${s2.titleScore} (${s2.reasons.join(",")})`);
});

test("bigramDice sanity: raw bigram overlap is high for shared generic tails, scorePair discounts it", () => {
  assert.equal(bigramDice("dragonhack", "dragonhack"), 1);
  assert.ok(bigramDice("dragonhack", "dragonhacks") > 0.9);
  // "lyfehack" vs "femmehack" share the whole "fehack" tail → raw bigram overlap is > 0.6…
  assert.ok(bigramDice("lyfehack", "femmehack") > 0.6);
  // …but scorePair discounts non-prefix-sharing bases, so they never enter the review queue.
  const s = scorePair(mk("LyfeHacks 2027", null, "2027-01-10", "2027-01-11"), mk("FemmeHacks 2027", null, "2027-03-20", "2027-03-20"));
  assert.ok(s.titleScore < 0.4, `expected discounted title score, got ${s.titleScore}`);
});

test("normalizeTitle handles curly apostrophes / accents", () => {
  assert.equal(normalizeTitle("KeanUHackThis’27"), "keanuhackthis 27");
  assert.equal(normalizeTitle("BrébeufHx 10.0"), "brebeufhx 10.0");
});

test("slugify produces readable ascii slugs (filler words dropped)", () => {
  assert.equal(slugify("DragonHacks 2027: Fire and Ice"), "dragonhacks-2027-fire-ice");
  assert.equal(slugify("Hack Canada 2027"), "hack-canada-2027");
  assert.equal(slugify("雾客松 WAKEATHON 2027"), "wakeathon-2027");
});

// ---------------------------------------------------------------------------
// Geo
// ---------------------------------------------------------------------------

test("resolveLocation maps cities, states and countries", () => {
  const sf = resolveLocation("San Francisco, California, USA");
  assert.equal(sf?.countryCode, "US");
  assert.equal(sf?.cityEn, "San Francisco");
  assert.equal(sf?.continent, "north-america");

  const chennai = resolveLocation("Chennai, Tamil Nadu, IN");
  assert.equal(chennai?.countryCode, "IN");
  assert.equal(chennai?.cityEn, "Chennai");

  const cn = resolveLocation("重庆市沙坪坝区曾家镇嘉陵江实验室，重庆，China");
  assert.equal(cn?.countryCode, "CN");
  assert.equal(cn?.cityEn, "Chongqing");

  const stateOnly = resolveLocation("Austin, TX");
  assert.equal(stateOnly?.countryCode, "US");
  const delhi = resolveLocation("Gurugram, Delhi NCR (Exact Venue TBA)");
  assert.equal(delhi?.countryCode, "IN");

  const countryOnly = resolveLocation("Nairobi, Kenya");
  assert.equal(countryOnly?.countryCode, "KE");

  assert.equal(resolveLocation("somewhere in the clouds"), null);
  assert.equal(countryByCode("IN")?.zh, "印度");
  // "online" / "Global Online virtual online" should not be misread as a place
  const online = resolveLocation("Global Online virtual online");
  assert.equal(online, null);
});

// ---------------------------------------------------------------------------
// Normalize helpers
// ---------------------------------------------------------------------------

test("inferTeam from Chinese and English strings", () => {
  const a = inferTeam("3–5 人/队 · 约 200–250 队");
  assert.equal(a.min, 3);
  assert.equal(a.max, 5);
  assert.equal(inferTeam("每队 1—4 人 · 支持单人参赛").max, 4);
  assert.equal(inferTeam("teams of 2-5 people").min, 2);
  assert.equal(inferTeam("no numbers here").max, null);
});

test("cleanText strips html and decodes entities", () => {
  assert.equal(cleanText("<p>Hello</p><p>World &amp; friends</p>"), "Hello\nWorld & friends");
  assert.equal(cleanText(""), null);
});

test("finalizeRecord fills defaults and classifies categories", () => {
  const rec = finalizeRecord({ sourceId: "devpost", externalId: "1", sourceUrl: "https://x.devpost.com", title: "AI Agent Hackathon 2027", startAt: "2027-01-01T00:00:00Z", endAt: "2027-01-05T00:00:00Z", tracks: ["Machine Learning/AI", "Beginner Friendly"] }, new Date("2026-12-22T00:00:00Z"));
  assert.equal(rec.startDate, "2027-01-01");
  assert.ok(rec.categories.includes("ai"));
  assert.ok(rec.eligibility.includes("open"));
  assert.equal(rec.verifiedAt, "2026-12-22T00:00:00.000Z");
  assert.equal(rec.locale, "en");
});

test("inferEligibility: students + professionals", () => {
  const keys = inferEligibility("Open to university students and working professionals");
  assert.ok(keys.includes("students"));
  assert.ok(keys.includes("professionals"));
});

// ---------------------------------------------------------------------------
// Source adapters (offline fixtures)
// ---------------------------------------------------------------------------

test("DoraHacks RSS parser extracts structured dh:* fields", () => {
  const xml = `<rss><channel><item>
    <title><![CDATA[VisionPsy Hackathon]]></title>
    <link>https://dorahacks.io/hackathon/2527</link>
    <description><![CDATA[11 to 17 January 2027 · Online · Submit on DoraHacks]]></description>
    <content:encoded><![CDATA[<h2>Details</h2><p>Build things &amp; ship.</p>]]></content:encoded>
    <enclosure url="https://cdn.dorahacks.io/x.jpg" length="0" type="image/jpg"/>
    <author>hi@dorahacks.com (Tether)</author>
    <dh:prize amount="2750" token="USD"/>
    <dh:timeline status="Ongoing" start="1797587580" preRegister="1799668800" end="1800201600" extended="false"/>
    <dh:location form="Virtual"/>
    <dh:tag>AI</dh:tag><dh:tag>agents</dh:tag>
    <dh:organizer id="14728">Tether</dh:organizer>
  </item></channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "VisionPsy Hackathon");
  assert.equal(items[0].prizeAmount, 2750);
  assert.equal(items[0].prizeToken, "USD");
  assert.equal(items[0].locationForm, "Virtual");
  assert.equal(items[0].organizer, "Tether");
  assert.deepEqual(items[0].tags, ["AI", "agents"]);
  assert.equal(items[0].status, "Ongoing");
});

test("sample fixtures from a live devpost payload parse (if present)", () => {
  const p = path.join(process.cwd(), "data", "raw", "devpost");
  if (!fs.existsSync(p)) return;
  const files = fs.readdirSync(p).filter((f) => f.endsWith(".json"));
  if (files.length === 0) return;
  const sample = JSON.parse(fs.readFileSync(path.join(p, files[0]), "utf8")) as { hackathons?: { title: string; submission_period_dates?: string }[] };
  assert.ok(Array.isArray(sample.hackathons));
  for (const h of sample.hackathons ?? []) {
    const period = parseDevpostPeriod(h.submission_period_dates);
    assert.ok(period !== null, `failed to parse period for ${h.title}: ${h.submission_period_dates}`);
    assert.match(period!.start, /^\d{4}-\d{2}-\d{2}$/);
  }
});

// ---------------------------------------------------------------------------
// FTS / search query plumbing
// ---------------------------------------------------------------------------

test("buildFtsQuery produces CJK phrase + latin prefix terms", () => {
  assert.equal(buildFtsQuery("agent"), `"agent"*`);
  assert.equal(buildFtsQuery("黑客松"), `"黑客 客松"`);
  assert.equal(buildFtsQuery("上海 AI"), `"上海" AND "ai"*`);
  assert.equal(buildFtsQuery("AI黑客松"), `"ai"* AND "黑客 客松"`);
  assert.equal(buildFtsQuery("  "), null);
  // operators in user input cannot break out of the quoted terms
  assert.equal(buildFtsQuery('foo OR "bar"'), `"foo"* AND "or"* AND "bar"*`);
});

test("segmentQuery splits long CJK runs into bigrams", () => {
  assert.equal(segmentQuery("智能体"), "智能 能体");
  assert.equal(segmentQuery("AI 智能体"), "AI 智能 能体");
});

test("search params round-trip", () => {
  const sp = { q: "agent", category: "ai,web3", mode: "online", closing: "7", sort: "deadline", prize: "50000", free: "1" };
  const q = parseSearchParams(sp);
  assert.deepEqual(q.categories, ["ai", "web3"]);
  assert.equal(q.closingIn, 7);
  assert.equal(q.prizeMin, 50000);
  assert.equal(q.freeOnly, true);
  const back = queryToParams(q);
  assert.equal(back.get("q"), "agent");
  assert.equal(back.get("category"), "ai,web3");
  assert.equal(back.get("closing"), "7");
});

test("invalid search params are dropped safely", () => {
  const q = parseSearchParams({ category: "not-a-cat", mode: "teleport", closing: "abc", sort: "bogus", page: "-3" });
  assert.deepEqual(q.categories, []);
  assert.deepEqual(q.modes, []);
  assert.equal(q.closingIn, null);
  assert.equal(q.sort, "relevance");
  assert.equal(q.page, 1);
});

test("searchEvents against a temp sqlite db end-to-end", async () => {
  // Use an isolated temp db so the test never depends on ingest state.
  const tmp = path.join(process.cwd(), "data", `test-${Date.now()}.db`);
  process.env.HACKDEX_DB = tmp;
  const { openDb } = await import("../src/lib/db");
  const { insertEvent, indexEventFts } = await import("../src/lib/ingest/pipeline");
  const { mergeAttached } = await import("../src/lib/ingest/merge");
  const { finalizeRecord } = await import("../src/lib/ingest/normalize");
  const db = openDb();
  const now = new Date("2026-12-22T00:00:00Z");
  const base = { sourceId: "devpost", externalId: "x", sourceUrl: "https://x.devpost.com", organizer: "Acme", verifiedAt: now.toISOString() };
  const mkRec = (id: string, title: string, extra: Record<string, unknown>) =>
    finalizeRecord({ ...base, externalId: id, title, startDate: "2027-01-10", endDate: "2027-01-12", regDeadline: "2027-01-05T00:00:00Z", mode: "online", ...extra }, now);
  const records = [
    mkRec("1", "Shanghai AI Agent Hackathon 2027", { cityZh: "上海", cityEn: "Shanghai", country: "中国", countryCode: "CN", continent: "asia", categories: ["ai"], prizeRaw: "总奖池 20 万元", prizeAmount: 200000, prizeCurrency: "CNY", prizeCny: 200000 }),
    mkRec("2", "Global Web3 Builders Sprint", { categories: ["web3"], prizeRaw: "$10,000", prizeAmount: 10000, prizeCurrency: "USD", prizeCny: 72000 }),
    mkRec("3", "雾客松 重庆跨年 AI 黑客松", { cityZh: "重庆", cityEn: "Chongqing", country: "中国", countryCode: "CN", continent: "asia", locale: "zh", categories: ["ai"] }),
  ];
  for (const rec of records) {
    const merged = mergeAttached([{ rec, trust: 0.9, sourceId: "devpost" }]);
    const id = insertEvent(db, merged, rec.title, rec.externalId, now.toISOString());
    indexEventFts(db, id);
  }
  // search "上海" → only the Shanghai event
  const r1 = searchEvents(db, { ...DEFAULT_QUERY, q: "上海" }, now);
  assert.equal(r1.total, 1);
  assert.equal(r1.items[0].title, "Shanghai AI Agent Hackathon 2027");
  // Chinese bigram query hits Chinese title
  const r2 = searchEvents(db, { ...DEFAULT_QUERY, q: "黑客松" }, now);
  assert.ok(r2.items.some((e) => e.title === "雾客松 重庆跨年 AI 黑客松"));
  // facet: prize >= 50000 → 2 events, category facet counts are disjunctive
  const r3 = searchEvents(db, { ...DEFAULT_QUERY, prizeMin: 50000 }, now);
  assert.equal(r3.total, 2);
  // facet: category ai & online
  const r4 = searchEvents(db, { ...DEFAULT_QUERY, categories: ["ai"], modes: ["online"] }, now);
  assert.equal(r4.total, 2);
  // facet counts for category ignore the category filter itself
  const aiBucket = r4.facets.categories.find((b) => b.key === "web3");
  assert.equal(aiBucket?.count, 1, "disjunctive facet should still show web3 count under an AI filter");
  // closing window 14 days → all 3 (deadline 2027-01-05 is within 14 days of 2026-12-22)
  const r5 = searchEvents(db, { ...DEFAULT_QUERY, closingIn: 14 }, now);
  assert.equal(r5.total, 3);
  // scope=ended excludes live events
  const r6 = searchEvents(db, { ...DEFAULT_QUERY, scope: "ended" }, now);
  assert.equal(r6.total, 0);
  db.close();
  fs.rmSync(tmp, { force: true });
  fs.rmSync(`${tmp}-wal`, { force: true });
  fs.rmSync(`${tmp}-shm`, { force: true });
});

// ---------------------------------------------------------------------------
// Registration fee parsing
// ---------------------------------------------------------------------------

import { parseFeeText, parseFeeInput } from "../src/lib/ingest/fee";

test("parseFeeText: paid amounts in fee context (INR / SGD / CNY / USD)", () => {
  const a = parseFeeText("Registration Fee : ₹499 per member (payable only after abstract selection)");
  assert.equal(a.cost, "paid");
  assert.equal(a.amount, 499);
  assert.equal(a.currency, "INR");
  assert.equal(a.perTeam, false);

  const b = parseFeeText("Fee: ₹2,500 per team (₹1,000 for IIT Delhi teams), non-refundable. Round 1 teams pay nothing.");
  assert.equal(b.cost, "paid");
  assert.equal(b.amount, 2500);
  assert.equal(b.perTeam, true);

  const c = parseFeeText("费用：每人 S$68，有减免名额。");
  assert.equal(c.cost, "paid");
  assert.equal(c.amount, 68);
  assert.equal(c.currency, "SGD");

  const d = parseFeeText("报名费 ¥50/人，含午餐");
  assert.equal(d.cost, "paid");
  assert.equal(d.amount, 50);
  assert.equal(d.currency, "CNY");
});

test("parseFeeText: explicit free statements", () => {
  for (const t of ["免费参加", "0报名费、作品产权归选手", "报名/评审/证书均不收费", "There is no registration fee.", "Registration fee: Free Registration opens: 20 December", "Free to enter, teams of 2-5"]) {
    const r = parseFeeText(t);
    assert.equal(r.cost, "free", `expected free for: ${t} → got ${JSON.stringify(r)}`);
  }
  // "免费" about a perk, not the entry fee
  const perk = parseFeeText("获奖团队可免费获得 3 个月云服务器额度");
  assert.equal(perk.cost, "unknown");
});

test("parseFeeText: prize and travel amounts are not fees", () => {
  assert.equal(parseFeeText("总奖池 20 万元，现金奖 $5,000").cost, "unknown");
  assert.equal(parseFeeText("Prize pool: $10,000. Travel reimbursement up to $500 for finalists.").cost, "unknown");
  assert.equal(parseFeeText("报名费待定，奖金 10000 元").cost, "unknown");
  // travel reimbursement sentence must not become a fee even if a fee keyword exists elsewhere
  const r = parseFeeText("Registration is free for students. Travel stipend of $500 available.");
  assert.equal(r.cost, "free");
});

test("parseFeeText: vague paid and unknown", () => {
  const v = parseFeeText("A small registration fee applies. Details on the official site.");
  assert.equal(v.cost, "paid");
  assert.equal(v.amount, null);
  assert.equal(parseFeeText("欢迎参加黑客松").cost, "unknown");
  assert.equal(parseFeeText(null).cost, "unknown");
});

test("parseFeeInput: structured form values", () => {
  assert.equal(parseFeeInput("免费").cost, "free");
  assert.equal(parseFeeInput("¥50").amount, 50);
  assert.equal(parseFeeInput("S$68").currency, "SGD");
  assert.equal(parseFeeInput("免费，但需缴纳 ¥100 押金").cost, "paid");
});

test("CJK titles sharing only a Latin acronym do NOT match by base title", () => {
  const a = mk("AIGC赏金猎人计划·第二期", null, "2027-01-10", "2027-02-10", null, "CN");
  const b = mk("超算互联网「科学有影」科学AIGC影像共创计划", null, "2027-01-10", "2027-02-10", null, "CN");
  const s = scorePair(a, b);
  assert.ok(!eligibleForAutoMerge({ total: s.total, titleScore: s.titleScore, reasons: s.reasons }), `unrelated CJK titles auto-merged: ${s.total} ${s.reasons.join(",")}`);
  // genuine same event with shared CJK head still matches
  const c = mk("雾客松 2027（WAKEATHON）重庆跨年 AI 黑客松", null, "2027-01-22", "2027-01-24", null, "CN");
  const d = mk("雾客松 WAKEATHON 2027 · 重庆跨年 AI 黑客松", null, "2027-01-22", "2027-01-24", null, "CN");
  const s2 = scorePair(c, d);
  assert.ok(eligibleForAutoMerge({ total: s2.total, titleScore: s2.titleScore, reasons: s2.reasons }));
});

test("parseFeeInput: free-word variants and unknown text", () => {
  assert.equal(parseFeeInput("免费活动").cost, "free");
  assert.equal(parseFeeInput("免费入场").cost, "free");
  assert.equal(parseFeeInput("免费参加").cost, "free");
  assert.equal(parseFeeInput("Free to enter").cost, "free");
  assert.equal(parseFeeInput("免费，但需缴纳 ¥100 押金").cost, "paid");
  assert.equal(parseFeeInput("如果我说了算").cost, "unknown");
});

// ---------------------------------------------------------------------------
// Semi-structured sources: HTML helpers + new adapters
// ---------------------------------------------------------------------------

import { decodeNextFlight, extractJsonLd, scanBalanced, stripTags, extractAnchors } from "../src/lib/ingest/html";
import { parseEthGlobalEvents } from "../src/lib/ingest/sources/ethglobal";
import { parseListingCards as parseSfCards, parseSfDateRange } from "../src/lib/ingest/sources/starfield";

test("html helpers: stripTags / entities / anchors / jsonld", () => {
  assert.equal(stripTags("<p>Hello &amp; <b>world</b> &#x2014; ok</p>"), "Hello & world — ok");
  const anchors = extractAnchors('<a href="/a?x=1">One</a><a href=\'/b\'>Two</a>');
  assert.deepEqual(anchors.map((a) => a.href), ["/a?x=1", "/b"]);
  const ld = extractJsonLd('<script type="application/ld+json">{"@graph":[{"@type":"Event","name":"X"}]}</script>');
  assert.equal(ld.length, 1);
  assert.equal(ld[0].name, "X");
});

test("scanBalanced + decodeNextFlight recover nested JSON from an RSC payload", () => {
  const payload = { events: [{ id: 1, name: "A", slug: "a", type: "hackathon", nested: { x: [1, 2, "}"] } }] };
  const flat = JSON.stringify(payload);
  const html = `<script>self.__next_f.push([1,${JSON.stringify("prefix " + flat + " suffix")}])</script>`;
  const flight = decodeNextFlight(html);
  const start = flight.indexOf("[", flight.indexOf('"events":') + 9);
  const scanned = scanBalanced(flight, start);
  assert.ok(scanned);
  assert.equal((scanned!.value as { length: number }).length, 1);
});

test("parseEthGlobalEvents keeps only hackathons", () => {
  const payload = { events: [
    { id: 1, name: "ETHGlobal Lisbon 2027", slug: "lisbon2027", type: "hackathon", medium: "physical", startTime: "2027-10-14T10:00:00Z", endTime: "2027-10-16T10:00:00Z" },
    { id: 2, name: "Pragma Lisbon 2027", slug: "pragma", type: "summit", startTime: "2027-10-15T00:00:00Z" },
    { id: 3, name: "Agentic Markets", slug: "agentic", type: "hackathon", medium: "virtual", startTime: "2026-12-03T00:00:00Z" },
  ] };
  const html = `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(payload).slice(1, -1))}])</script>`;
  const evs = parseEthGlobalEvents(html);
  assert.deepEqual(evs.map((e) => e.slug), ["lisbon2027", "agentic"]);
});

test("parseSfDateRange handles the Starfield date formats", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  assert.deepEqual(parseSfDateRange("Nov 30, 2026 – Jan 31, 2027", now), { start: "2026-11-30", end: "2027-01-31" });
  assert.deepEqual(parseSfDateRange("Jan 10 – 12, 2027", now), { start: "2027-01-10", end: "2027-01-12" });
  assert.deepEqual(parseSfDateRange("Feb 28 – Mar 2, 2025", now), { start: "2025-02-28", end: "2025-03-02" });
  // no year: December is treated as the current year (still upcoming relative to Dec 23)
  assert.deepEqual(parseSfDateRange("Dec 14 – 22", now), { start: "2026-12-14", end: "2026-12-22" });
  assert.equal(parseSfDateRange("TBD", now), null);
});

test("parseListingCards reads Starfield Labs card markup", () => {
  const html = `<article class="x"><div data-slot="media"><img src="https://images.starfieldlabs.ai/events/abc/960.webp" alt=""/></div>
    <div data-slot="body"><h2 data-slot="title"><a href="/ai-hackathons/ultimate-ai-game-hackathon">Ultimate AI Game Hackathon</a></h2>
    <p data-slot="meta"><span class="line-clamp-2">Took the week off for GTA VI? Respect.</span></p>
    <div><span data-slot="chip">Nov 30, 2026 – Jan 31, 2027</span></div>
    <div data-slot="foot"><p><span>Top prize</span><span><span class="block truncate">PS5 Pro + GTA VI</span></span></p></div></div>
    <div data-slot="status"><span data-slot="status-line"><span>Live</span></span></div>
    <span data-slot="pill">Online</span></article>`;
  const cards = parseSfCards(html);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].slug, "ultimate-ai-game-hackathon");
  assert.equal(cards[0].dateText, "Nov 30, 2026 – Jan 31, 2027");
  assert.equal(cards[0].prize, "PS5 Pro + GTA VI");
  assert.equal(cards[0].online, true);
  assert.equal(cards[0].statusText, "Live");
});

// ---------------------------------------------------------------------------
// Semi-structured community sources: article extraction, awesome lists, university notices, WeChat
// ---------------------------------------------------------------------------

import { extractEventFromArticle, isExtractableEvent, findDates } from "../src/lib/ingest/articleExtract";
import { parseEnglishDateRange } from "../src/lib/ingest/sources/awesomehackathon";
import { extractNoticeRefs } from "../src/lib/ingest/sources/university";
import { parseWechatArticle } from "../src/lib/ingest/sources/articles";

test("findDates: Chinese full dates, abbreviated dates and month-day ranges without year", () => {
  const hits = findDates("报名截止：2027年3月1日；决赛 2027年5月10日至6月15日；初赛 1月22日-24日", 2026, 12);
  const ymds = hits.map((h) => h.ymd);
  assert.ok(ymds.includes("2027-03-01"));
  assert.ok(ymds.includes("2027-05-10"));
  assert.ok(ymds.includes("2027-06-15"));
  assert.ok(ymds.includes("2027-01-22"));
  // "-24日" is a day-only continuation, resolved by the range extractor rather than as a separate hit:
  const ex = extractEventFromArticle({ title: "2027 杭州黑客松报名", summary: "活动时间：2027年1月22日-24日", url: "x", publishedAt: "2026-12-01" });
  assert.equal(ex.startDate, "2027-01-22");
  assert.equal(ex.endDate, "2027-01-24");
});

test("extractEventFromArticle: HIT/USTC-style competition notices", () => {
  const hit = extractEventFromArticle({
    title: "关于组织第十届中国高校智能机器人创意大赛的通知",
    summary: "各学院：区域赛报名截止时间：2027年3月1日。全国赛时间：2027年6月15-17日。",
    url: "https://today.hit.edu.cn/article/2026/12/21/134724", publishedAt: "2026-12-23T04:03:00Z",
  });
  assert.equal(hit.isEventTitle, true);
  assert.equal(isExtractableEvent(hit), true);
  assert.equal(hit.regDeadline, "2027-03-01");
  assert.equal(hit.startDate, "2027-06-15");
  assert.equal(hit.endDate, "2027-06-17");
  assert.equal(hit.mode, "offline");

  const ustc = extractEventFromArticle({
    title: "关于举办中国科学技术大学2026-2027年3D打印创新设计大赛的通知",
    summary: "报名截止日期：2026年12月31日。作品提交截止：2027年1月10日。决赛：2027年3月15日。",
    url: "x", publishedAt: "2026-12-10",
  });
  assert.equal(ustc.regDeadline, "2026-12-31");
  assert.ok(ustc.startDate !== null);
});

test("extractEventFromArticle: rejects recaps, admin notices and dateless posts; requires start date to be an event", () => {
  const recap = extractEventFromArticle({ title: "我校学子在第十届全国大学生智能汽车竞赛中荣获佳绩", summary: "2026年12月20日，大赛圆满落幕。", url: "x", publishedAt: "2026-12-21" });
  assert.equal(isExtractableEvent(recap), false);
  assert.equal(recap.isRecap, true);
  const notice = extractEventFromArticle({ title: "关于2027年寒假放假时间安排及有关工作要求的通知", summary: "2027年1月10日放假。", url: "x", publishedAt: "2026-12-21" });
  assert.equal(isExtractableEvent(notice), false);
  const dateless = extractEventFromArticle({ title: "百度飞桨黑客马拉松第三期--Laplace分布算子开发经验分享", summary: "经验分享。", url: "x", publishedAt: "2023-02-03" });
  assert.equal(isExtractableEvent(dateless), false);
  const deadlineOnly = extractEventFromArticle({ title: "2027 全国大学生 AI 应用创新大赛报名开启", summary: "报名截止时间为 2027年1月15日。", url: "x", publishedAt: "2026-12-01" });
  assert.equal(isExtractableEvent(deadlineOnly), true);
  assert.equal(deadlineOnly.startDate, null);
  assert.equal(deadlineOnly.regDeadline, "2027-01-15");
});

test("extractEventFromArticle: WeChat title-city preference and single-date event day", () => {
  const wx = extractEventFromArticle({
    title: "我们在北京办的百人恋爱黑客松，要来上海了！！",
    summary: "而2027年3.13白色情人节，这场大型恋爱实验将来到上海！预报名正式启动！",
    url: "x", publishedAt: "2026-12-16T04:39:45.000Z",
  });
  assert.equal(wx.startDate, "2027-03-13");
  assert.equal(wx.cityZh, "上海");
  assert.equal(isExtractableEvent(wx), true);
});

test("parseEnglishDateRange handles HackHQ / Hackathon Radar / HackTrack-EU formats", () => {
  assert.deepEqual(parseEnglishDateRange("Jan 10, 2027 – Feb 1, 2027", 2026), { start: "2027-01-10", end: "2027-02-01" });
  assert.deepEqual(parseEnglishDateRange("11 Dec-13, 2026", 2026), { start: "2026-12-11", end: "2026-12-13" });
  assert.deepEqual(parseEnglishDateRange("9 Jan 2027", 2026), { start: "2027-01-09", end: "2027-01-09" });
  assert.deepEqual(parseEnglishDateRange("Jul 18, 2018 – Jan 1, 2030", 2026), { start: "2018-07-18", end: "2030-01-01" });
  assert.equal(parseEnglishDateRange("TBD", 2026), null);
});

test("extractNoticeRefs picks competition notices and drops PDFs / navigation links", () => {
  const html = `<a href="/article/2026/12/21/134724">关于组织第十届中国高校智能机器人创意大赛的通知</a>
    <a href="/article/2026/12/21/134725">关于做好2027年寒假放假安排的通知</a>
    <a href="/files/plan.pdf">关于举办第十届大赛的通知.pdf</a>
    <a href="/article/2026/12/20/134700">第三届创新创业教育高质量发展论坛</a>`;
  const refs = extractNoticeRefs(html, "https://today.hit.edu.cn/", /关于组织|关于举办|大赛|竞赛/);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].url, "https://today.hit.edu.cn/article/2026/12/21/134724");
  assert.match(refs[0].title, /智能机器人创意大赛/);
});

test("parseWechatArticle extracts og:title / description / published time and skips empty", () => {
  const html = `<html><head><meta property="og:title" content="测试黑客松 2027 报名开启" /><meta property="og:description" content="2027年3月13日，上海。报名截止 2027年2月28日。" /></head><body><div id="js_content">正文</div><script>var ct = "1765888785";</script></body></html>`;
  const art = parseWechatArticle(html, "https://mp.weixin.qq.com/s/abc");
  assert.ok(art);
  assert.equal(art!.title, "测试黑客松 2027 报名开启");
  assert.match(art!.description, /2027年3月13日/);
  assert.ok(art!.publishedAt && art!.publishedAt.startsWith("2025-12-16"));
  assert.equal(parseWechatArticle("<html></html>", "x"), null);
});

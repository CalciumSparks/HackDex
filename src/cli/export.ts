/**
 * Static JSON export of the live index (for SSG / CDN / third parties).
 *   npm run export            → data/export/events.json + closing.json + feed.xml
 *   npm run export -- --days 14  → closing window size for closing.json
 */
import fs from "node:fs";
import path from "node:path";
import { openDb } from "../lib/db";
import { DEFAULT_QUERY, searchAll, getIndexStats } from "../lib/search";
import { CATEGORIES } from "../lib/taxonomy";

const daysIdx = process.argv.indexOf("--days");
const DAYS = daysIdx >= 0 ? Number(process.argv[daysIdx + 1]) || 14 : 14;
const db = openDb();
const now = new Date();
const outDir = path.join(process.cwd(), "data", "export");
fs.mkdirSync(outDir, { recursive: true });

function shape(e: ReturnType<typeof searchAll>[number]) {
  return {
    id: e.slug,
    title: e.title,
    title_alt: e.title_alt,
    status: e.status,
    mode: e.mode,
    city: e.city,
    country: e.country,
    country_code: e.country_code,
    start_date: e.start_date,
    end_date: e.end_date,
    reg_deadline: e.reg_deadline,
    deadline_kind: e.deadline_kind,
    organizer: e.organizer,
    prize_raw: e.prize_raw,
    prize_cny: e.prize_cny,
    prize_currency: e.prize_currency,
    fee: e.cost === "unknown" ? null : { type: e.cost, amount: e.fee_amount, currency: e.fee_currency, cny: e.fee_cny, per_team: !!e.fee_per_team },
    categories: e.categories,
    eligibility: e.eligibility,
    tags: e.tags.slice(0, 8),
    url: e.apply_url ?? e.official_url,
    official_url: e.official_url,
    sources: e.sources,
    source_count: e.source_count,
    quality_score: e.quality_score,
    last_verified_at: e.last_verified_at,
  };
}

const live = searchAll(db, { ...DEFAULT_QUERY, scope: "live", sort: "deadline", pageSize: 60 }, now);
const closing = searchAll(db, { ...DEFAULT_QUERY, scope: "live", closingIn: DAYS, sort: "deadline", pageSize: 60 }, now);
const stats = getIndexStats(db, now);

const meta = {
  generated_at: now.toISOString(),
  site: "HackDex",
  license: "Aggregated public metadata; each event belongs to its organizer. Attribution links included.",
  total_live: live.length,
  closing_window_days: DAYS,
  sources: stats.sources,
  schema_version: "1.0",
};

fs.writeFileSync(path.join(outDir, "events.json"), JSON.stringify({ ...meta, items: live.map(shape) }, null, 1));
fs.writeFileSync(path.join(outDir, "closing.json"), JSON.stringify({ ...meta, items: closing.map(shape) }, null, 1));

// RSS 2.0 feed of the soonest-closing live events
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const items = closing
  .slice(0, 60)
  .map((e) => {
    const desc = [e.organizer, e.reg_deadline ? `截止 ${e.reg_deadline.slice(0, 10)}` : null, e.prize_raw, e.city].filter(Boolean).join(" · ");
    return `    <item>
      <title>${esc(e.title)}</title>
      <link>${esc(e.apply_url ?? e.official_url ?? "http://localhost:3000")}</link>
      <guid isPermaLink="false">hackdex:${esc(e.slug)}</guid>
      <category>${esc(e.categories[0] ?? "")}</category>
      <description>${esc(desc)}</description>
      ${e.reg_deadline ? `<pubDate>${new Date(e.reg_deadline).toUTCString()}</pubDate>` : ""}
    </item>`;
  })
  .join("\n");
const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>HackDex · ${DAYS} 天内截止的黑客松</title>
    <link>http://localhost:3000/</link>
    <description>Aggregated hackathons closing within ${DAYS} days. ${meta.generated_at}</description>
    <language>zh-CN</language>
${items}
  </channel>
</rss>
`;
fs.writeFileSync(path.join(outDir, "feed.xml"), rss);
// categories reference
fs.writeFileSync(path.join(outDir, "categories.json"), JSON.stringify(CATEGORIES.map((c) => ({ slug: c.slug, zh: c.zh, en: c.en })), null, 1));

console.log(`exported ${live.length} live events → ${path.relative(process.cwd(), outDir)}/events.json`);
console.log(`exported ${closing.length} closing within ${DAYS}d → closing.json (+ feed.xml)`);
console.log(`bytes:`, fs.statSync(path.join(outDir, "events.json")).size);
db.close();

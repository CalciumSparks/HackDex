import { getDb } from "@/lib/db";
import { recentChanges, changeTag, changeFieldLabel, changeRawSummary } from "@/lib/changes";
import { siteUrl } from "@/lib/notify";

export const dynamic = "force-dynamic";

const MAX_ITEMS = 50;
const WINDOW_DAYS = 30;

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * GET /api/feeds/changes — RSS 2.0 of recent event field changes (last 30 days, up to 50 items).
 * Item title: "【截止变更】Event title: 2026-12-31 → 2027-01-05"
 * Link:       {site}/events/{slug}
 * guid:       change-<id>  (isPermaLink="false")
 */
export async function GET() {
  const db = getDb();
  const base = siteUrl();
  const items = recentChanges(db, MAX_ITEMS, WINDOW_DAYS);

  const lastBuildRaw = items[0]?.created_at;
  const lastBuildDate = lastBuildRaw && !Number.isNaN(Date.parse(lastBuildRaw)) ? new Date(lastBuildRaw) : new Date();
  const itemXml = items
    .map((c) => {
      const title = `【${changeTag(c.field)}】${c.event_title}: ${changeRawSummary(c)}`;
      const url = `${base}/events/${encodeURIComponent(c.slug)}`;
      const desc = `${c.event_title} 的「${changeFieldLabel(c.field)}」更新为：${c.new_value ?? "未注明"}（原：${c.old_value ?? "未注明"}）`;
      const pub = new Date(c.created_at);
      return `    <item>
      <title>${escXml(title)}</title>
      <link>${escXml(url)}</link>
      <guid isPermaLink="false">change-${c.id}</guid>
      <category>${escXml(changeTag(c.field))}</category>
      <description>${escXml(desc)}</description>
      <pubDate>${Number.isNaN(pub.getTime()) ? new Date().toUTCString() : pub.toUTCString()}</pubDate>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>HackDex · 赛事信息变更</title>
    <link>${escXml(base + "/")}</link>
    <atom:link href="${escXml(base + "/api/feeds/changes")}" rel="self" type="application/rss+xml" />
    <description>HackDex 收录赛事最近 ${WINDOW_DAYS} 天内的字段变更（截止时间、标题、奖金、地点等）。</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuildDate.toUTCString()}</lastBuildDate>
    <ttl>60</ttl>
${itemXml}
  </channel>
</rss>
`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}

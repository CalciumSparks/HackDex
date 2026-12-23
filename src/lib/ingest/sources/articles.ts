import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { extractEventFromArticle, isExtractableEvent, prizeFromExtraction } from "../articleExtract";
import { stripTags, decodeEntities, extractJsonLd } from "../html";
import { cleanText } from "../normalize";
import { resolveLocation } from "../../geo";
import { toDateOnly } from "../../dates";
import { getDb } from "../../db";

/**
 * 掘金文章 + 微信公众号文章 — community / media posts that announce hackathons.
 *
 * 掘金 (juejin.cn): public search endpoint `GET https://api.juejin.cn/search_api/v1/search`
 * returns article metadata (title, brief, ctime, author). Search terms are curated; we keep
 * posts from the last ~540 days whose title reads like an event notice and whose brief/body
 * carries dates. Note: 掘金's search index is mostly historical write-ups, so recall is low
 * — the source is kept for newer event announcements and long-tail Chinese events.
 *
 * 微信公众号 (mp.weixin.qq.com): there is no public full-site search (Sogou WeChat search
 * blocks automated clients), so this adapter only enriches WeChat article links that other
 * sources already surfaced (from event records' source/apply URLs and a curated config
 * list). Each article page is fetched once; title/description come from og:meta (with
 * `msg_title` fallback) and the article text is used for event-date extraction.
 */
export const SOURCE: SourceDef = {
  id: "articles",
  name: "掘金 / 微信公众号文章",
  kind: "api",
  homepage: "https://juejin.cn/search?query=黑客松",
  fetchIntervalMinutes: 720,
  trustWeight: 0.55,
  robotsPolicy: "掘金 public search API (one request per curated query, 16 queries max); mp.weixin.qq.com article pages fetched only for links already surfaced by other sources or curated (max 12 per run, 0.4s delay).",
  adapterConfig: {
    juejinSearchUrl: "https://api.juejin.cn/search_api/v1/search",
    queries: ["黑客松", "黑客马拉松", "hackathon 报名", "AI 黑客松 大赛", "创客大赛 报名", "创新大赛 2027", "编程马拉松", "开发者大赛 报名", "算法大赛 报名", "hackathon 2027", "黑客松 2026", "AI 黑客松", "开源 黑客松", "线上 黑客松 报名", "hackathon 大赛"],
    maxAgeDays: 540,
    maxPages: 1,
    pageLimit: 20,
    maxDetailFetches: 10,
    wechatNote: "WeChat article links are discovered from the database (event_sources urls) at run time; no crawling of search engines.",
  },
};

// ---------------------------------------------------------------------------
// 掘金 search API
// ---------------------------------------------------------------------------
interface JjItem {
  result_type?: number;
  result_model?: {
    article_id?: string;
    article_info?: {
      article_id?: string;
      title?: string;
      brief_content?: string;
      ctime?: string | number;
      link_url?: string;
      cover_image?: string;
      content?: string;
      app_html_content?: string;
      web_html_content?: string;
    };
    author_user_info?: { user_name?: string };
    tags?: { tag_name?: string }[];
  };
}

interface JjResponse { err_no?: number; data?: JjItem[]; has_more?: boolean; cursor?: string }

function juejinArticleUrl(item: JjItem): string | null {
  const ai = item.result_model?.article_info;
  if (!ai?.article_id) return null;
  const link = (ai.link_url ?? "").trim();
  if (/^https?:\/\//.test(link) && /juejin\.cn\//.test(link)) return link.replace(/^https?:\/\/juejin\.im\//, "https://juejin.cn/");
  return `https://juejin.cn/post/${ai.article_id}`;
}

/** Extract the readable article text from a Juejin post page (SSR HTML). */
export function extractPostBody(html: string): string {
  // The article body lives in <div id="article-root"> … <div class="article-viewer markdown-body">.
  // Slice from that container to the next <script> (or 80k chars) to skip site navigation chrome.
  let region = html;
  const start = html.indexOf('id="article-root"');
  if (start >= 0) {
    const after = html.indexOf("<script", start);
    region = html.slice(start, after > start && after - start < 120_000 ? after : start + 80_000);
  }
  const stripped = region.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, "\n");
  return decodeEntities(stripped).replace(/\n\s*\n+/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, 6000);
}

async function fetchJuejin(ctx: SourceContext): Promise<RecordDraft[]> {
  const cfg = SOURCE.adapterConfig;
  const out = new Map<string, RecordDraft>();
  const nowMs = ctx.now.getTime();
  const cutoff = nowMs - Number(cfg.maxAgeDays ?? 540) * 86_400_000;
  const maxDetailFetches = Number(cfg.maxDetailFetches ?? 10);
  let detailFetches = 0;

  for (const q of cfg.queries as string[]) {
    const url = `${cfg.juejinSearchUrl}?query=${encodeURIComponent(q)}&aid=2608&id_type=0&cursor=0&limit=${Number(cfg.pageLimit ?? 20)}`;
    let data: JjResponse;
    try {
      const res = await fetchText(SOURCE.id, url, { accept: "application/json", timeoutMs: 20000 });
      data = JSON.parse(res.text) as JjResponse;
    } catch (e) {
      ctx.log(`juejin query "${q}" failed: ${(e as Error).message}`);
      continue;
    }
    await politeDelay(250);
    for (const item of data.data ?? []) {
      const ai = item.result_model?.article_info;
      if (!ai?.title) continue;
      const id = ai.article_id ?? item.result_model?.article_id;
      if (!id || out.has(`juejin:${id}`)) continue;
      const ctimeMs = Number(ai.ctime) * 1000;
      if (Number.isFinite(ctimeMs) && ctimeMs < cutoff) continue;
      const publishedAt = Number.isFinite(ctimeMs) ? new Date(ctimeMs).toISOString() : null;
      const brief = decodeEntities(String(ai.brief_content ?? ""));
      // Title-level pre-filter; the body (with dates) is fetched from the post page for promising hits.
      const pre = extractEventFromArticle({ title: ai.title, summary: brief, url: "", publishedAt });
      if (!pre.isEventTitle || pre.isRecap) continue;
      let body: string | null = null;
      const maybeContent = String(ai.content ?? ai.web_html_content ?? ai.app_html_content ?? "");
      if (maybeContent.length > 80) body = stripTags(maybeContent).slice(0, 3500);
      let ex = extractEventFromArticle({ title: ai.title, summary: brief, content: body, url: "", publishedAt });
      if (!isExtractableEvent(ex) && detailFetches < maxDetailFetches) {
        const articleUrl0 = juejinArticleUrl(item);
        if (articleUrl0) {
          detailFetches++;
          try {
            const page = await fetchText(SOURCE.id, articleUrl0, { accept: "text/html", timeoutMs: 20000 });
            const pageText = extractPostBody(page.text);
            if (pageText.length > 60) {
              body = pageText.slice(0, 4000);
              ex = extractEventFromArticle({ title: ai.title, summary: brief, content: body, url: "", publishedAt });
            }
          } catch (e) {
            ctx.log(`juejin detail failed: ${(e as Error).message}`);
          }
          await politeDelay(300);
        }
      }
      if (!isExtractableEvent(ex)) continue;
      const articleUrl = juejinArticleUrl(item);
      if (!articleUrl) continue;
      const cityZh = ex.cityZh;
      const geo = cityZh ? resolveLocation(cityZh) : null;
      const prize = prizeFromExtraction(ex.prizeRaw);
      const author = item.result_model?.author_user_info?.user_name ?? null;
      out.set(`juejin:${id}`, {
        sourceId: SOURCE.id,
        externalId: `juejin:${id}`,
        sourceUrl: articleUrl,
        applyUrl: articleUrl,
        title: ai.title.trim(),
        summary: brief ? brief.slice(0, 220) : null,
        description: body ?? brief ?? null,
        organizer: author,
        organizerUrl: null,
        startAt: ex.startDate ? `${ex.startDate}T00:00:00Z` : null,
        endAt: ex.endDate ? `${ex.endDate}T23:59:59Z` : null,
        startDate: ex.startDate,
        endDate: ex.endDate ?? ex.startDate,
        regDeadline: ex.regDeadline,
        deadlineKind: ex.regDeadline ? "registration" : "unknown",
        mode: ex.mode,
        cityZh: geo?.cityZh ?? cityZh,
        cityEn: geo?.cityEn ?? null,
        region: geo?.region ?? null,
        country: geo?.country ?? null,
        countryCode: geo?.countryCode ?? null,
        continent: geo?.continent ?? null,
        venue: null,
        lat: geo?.lat ?? null,
        lng: geo?.lng ?? null,
        geoConfidence: geo?.confidence ?? 0,
        prizeRaw: ex.prizeRaw,
        prizeAmount: prize.amount,
        prizeCurrency: prize.currency,
        prizeCny: prize.cny,
        feeRaw: ex.feeRaw,
        tracks: (item.result_model?.tags ?? []).map((t) => t.tag_name ?? "").filter(Boolean).slice(0, 6),
        tags: ["掘金", "文章"],
        coverImage: ai.cover_image ? ai.cover_image.split("#")[0] : null,
        sourceStatusRaw: "article",
        locale: /[\u4e00-\u9fff]/.test(ai.title) ? "zh" : "en",
        verifiedAt: ctx.now.toISOString(),
      });
    }
  }
  ctx.log(`juejin: ${out.size} article-derived events`);
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// 微信公众号 articles (known links only)
// ---------------------------------------------------------------------------
export interface WechatArticle {
  title: string;
  description: string;
  url: string;
  publishedAt: string | null;
  body: string;
}

/** Parse an mp.weixin.qq.com article HTML into its title / description / body text. */
export function parseWechatArticle(html: string, url: string): WechatArticle | null {
  const ogTitle = html.match(/property="og:title"\s+content="([^"]*)"/)?.[1];
  const msgTitle = html.match(/var\s+msg_title\s*=\s*'([^']*)'/)?.[1];
  const rawTitle = ogTitle ?? msgTitle ?? html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  const title = decodeEntities(rawTitle).trim();
  if (!title) return null;
  const ogDesc = html.match(/property="og:description"\s+content="([^"]*)"/)?.[1] ?? "";
  const description = decodeEntities(ogDesc).replace(/\\x0[ad]/g, " ").replace(/[\r\n]+/g, " ").trim();
  // Publish time: `var ct = "1766..."` or `createTime = '2026-12-20'`
  let publishedAt: string | null = null;
  const ct = html.match(/var\s+ct\s*=\s*"(\d{9,13})"/) ?? html.match(/create_time\s*[:=]\s*["']?(\d{9,13})/);
  if (ct) {
    const n = Number(ct[1]);
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() > 2000) publishedAt = d.toISOString();
  }
  if (!publishedAt) {
    const m = html.match(/(20\d{2})[-年](\d{1,2})[-月](\d{1,2})/);
    if (m) publishedAt = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  // Body: WeChat stores the rendered article HTML twice — once in the #js_content DOM and once
  // as a JS-escaped string `content_noencode: '\x3csection...'`. The escaped copy survives fetch
  // as-is, so decode it (\xNN escapes), then strip tags. Fall back to #js_content / og:description.
  let body = description;
  const cnStart = html.indexOf("content_noencode:");
  if (cnStart >= 0) {
    const quote = html.indexOf("'", cnStart);
    const end = quote >= 0 ? findJsStringEnd(html, quote) : -1;
    if (quote >= 0 && end > quote) {
      const decoded = decodeJsEscapes(html.slice(quote + 1, end));
      const text = stripTags(decoded);
      if (text.length > body.length) body = text.slice(0, 4000);
    }
  }
  if (body === description) {
    const start = html.search(/<div[^>]+id="js_content"/i);
    if (start >= 0) {
      const after = html.indexOf("<script", start);
      const raw = html.slice(start, after > start ? after : start + 200_000);
      const text = stripTags(raw);
      if (text.length > body.length) body = text.slice(0, 4000);
    }
  }
  return { title, description, url, publishedAt, body };
}

/** Find the closing single quote of a JS string literal starting at `quote` (handles \\' and \\xNN escapes). */
function findJsStringEnd(src: string, quote: number): number {
  for (let i = quote + 1; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") { i++; continue; }
    if (c === "'") return i;
  }
  return -1;
}

function decodeJsEscapes(s: string): string {
  return s
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\n/g, "\n")
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\");
}

function normalizeWechatUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.hostname !== "mp.weixin.qq.com") return null;
    if (!/^\/s(\/|$)/.test(u.pathname) && !u.searchParams.has("__biz")) return null;
    // keep the identifying part only (drop tracking params like scene, chksm, srcid)
    const keep = new URL(u.origin + u.pathname);
    return keep.toString();
  } catch {
    return null;
  }
}

async function fetchWechat(ctx: SourceContext, knownLinks: string[]): Promise<RecordDraft[]> {
  const urls = [...new Set(knownLinks.map(normalizeWechatUrl).filter((u): u is string => !!u))].slice(0, 12);
  const out: RecordDraft[] = [];
  for (const url of urls) {
    let html = "";
    try {
      const res = await fetchText(SOURCE.id, url, { accept: "text/html", timeoutMs: 25000 });
      html = res.text;
    } catch (e) {
      ctx.log(`wechat article ${url.slice(-20)} failed: ${(e as Error).message}`);
      continue;
    }
    await politeDelay(350);
    const art = parseWechatArticle(html, url);
    if (!art) continue;
    const ex = extractEventFromArticle({ title: art.title, summary: art.description, content: art.body, url, publishedAt: art.publishedAt });
    if (!isExtractableEvent(ex)) {
      ctx.log(`wechat article skipped (not an event notice): ${art.title.slice(0, 30)}`);
      continue;
    }
    const geo = ex.cityZh ? resolveLocation(ex.cityZh) : null;
    const prize = prizeFromExtraction(ex.prizeRaw);
    const idToken = url.match(/\/s\/([A-Za-z0-9_-]+)/)?.[1] ?? Buffer.from(url).toString("base64url").slice(0, 22);
    out.push({
      sourceId: SOURCE.id,
      externalId: `wechat:${idToken}`,
      sourceUrl: url,
      applyUrl: url,
      title: art.title,
      summary: art.description ? art.description.slice(0, 240) : null,
      description: cleanText(art.body)?.slice(0, 2500) ?? null,
      organizer: /公众号|微信/.test(art.body.slice(0, 300)) ? null : null,
      organizerUrl: null,
      startAt: ex.startDate ? `${ex.startDate}T00:00:00Z` : null,
      endAt: ex.endDate ? `${ex.endDate}T23:59:59Z` : null,
      startDate: ex.startDate,
      endDate: ex.endDate ?? ex.startDate,
      regDeadline: ex.regDeadline,
      deadlineKind: ex.regDeadline ? "registration" : "unknown",
      mode: ex.mode,
      cityZh: geo?.cityZh ?? ex.cityZh,
      cityEn: geo?.cityEn ?? null,
      region: geo?.region ?? null,
      country: geo?.country ?? null,
      countryCode: geo?.countryCode ?? null,
      continent: geo?.continent ?? null,
      venue: null,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
      geoConfidence: geo?.confidence ?? 0,
      prizeRaw: ex.prizeRaw,
      prizeAmount: prize.amount,
      prizeCurrency: prize.currency,
      prizeCny: prize.cny,
      feeRaw: ex.feeRaw,
      tracks: [],
      tags: ["微信公众号", "文章"],
      coverImage: null,
      sourceStatusRaw: "article",
      locale: "zh",
      verifiedAt: ctx.now.toISOString(),
    });
  }
  ctx.log(`wechat: ${out.length} article-derived events from ${urls.length} known links`);
  return out;
}

/**
 * Discover WeChat article links already present in the database (event source/apply URLs),
 * so the adapter stays stateless and never crawls search engines.
 */
function knownWechatLinks(ctx: SourceContext): string[] {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT source_url AS u FROM event_sources WHERE is_active = 1 AND source_url LIKE '%mp.weixin.qq.com%'
         UNION SELECT apply_url AS u FROM event_sources WHERE is_active = 1 AND apply_url LIKE '%mp.weixin.qq.com%'
         UNION SELECT official_url AS u FROM events WHERE is_active = 1 AND official_url LIKE '%mp.weixin.qq.com%' LIMIT 12`,
      )
      .all() as { u: string }[];
    const extra = ["https://mp.weixin.qq.com/s/HMG_o3QmhHDinnG43auAnA"];
    return [...rows.map((r) => r.u), ...extra];
  } catch {
    return ["https://mp.weixin.qq.com/s/HMG_o3QmhHDinnG43auAnA"];
  }
}

export async function fetchArticles(ctx: SourceContext): Promise<RecordDraft[]> {
  const jj = await fetchJuejin(ctx);
  const wx = await fetchWechat(ctx, knownWechatLinks(ctx));
  return [...jj, ...wx];
}

export { extractJsonLd, toDateOnly };

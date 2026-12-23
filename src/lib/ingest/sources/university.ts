import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { extractEventFromArticle, isExtractableEvent, findDates, prizeFromExtraction } from "../articleExtract";
import { extractAnchors, stripTags, absoluteUrl, decodeEntities } from "../html";
import { toDateOnly } from "../../dates";
import { cleanText } from "../normalize";
import { resolveLocation } from "../../geo";

/**
 * 高校 / 孵化器通知公告页 — semi-structured Chinese notice lists.
 *
 * Each university publishes a "通知公告 / 通知 / 创新创业" list page whose items are
 * plain <a> links; competition notices ("关于组织…大赛的通知", "关于举办…大赛的通知")
 * carry the event dates and registration deadline in the notice text. We read the list
 * page, pre-filter by title keywords, then fetch the matching notice pages (bounded,
 * polite) and extract dates / mode / city with the shared article extractor.
 *
 * Sources configured below were verified reachable at implementation time (some .edu.cn
 * hosts block automated clients or require JS — they are intentionally omitted).
 */
export const SOURCE: SourceDef = {
  id: "university",
  name: "高校官网通知公告",
  kind: "html",
  homepage: "https://today.hit.edu.cn/",
  fetchIntervalMinutes: 720,
  trustWeight: 0.86,
  robotsPolicy: "Public university notice pages; one list fetch per university + at most maxDetailRefs notice pages per run with a 0.3s delay.",
  adapterConfig: {
    sites: [
      { id: "hit", name: "哈尔滨工业大学（今日哈工大）", listUrl: "https://today.hit.edu.cn/", baseUrl: "https://today.hit.edu.cn", city: "哈尔滨", maxDetailRefs: 14, titleFilter: /关于组织|关于举办|关于启动|关于征集|报名|大赛|竞赛|挑战赛|创新设计大赛|智能机器人创意大赛/i, browserUa: true },
      { id: "ustc", name: "中国科学技术大学 通知公告", listUrl: "https://www.ustc.edu.cn/tzgg.htm", baseUrl: "https://www.ustc.edu.cn", city: "合肥", maxDetailRefs: 12, titleFilter: /举办|组织|大赛|竞赛|挑战赛|创新|创业|征集|选拔|训练营/i },
      { id: "sjtu", name: "上海交通大学 通知公告", listUrl: "https://www.sjtu.edu.cn/tg/index.html", baseUrl: "https://www.sjtu.edu.cn", city: "上海", maxDetailRefs: 12, titleFilter: /大赛|竞赛|挑战赛|创新创业|创业大赛|创新大赛|征集|训练营|黑客松|科创/i },
    ],
  },
};

interface SiteCfg { id: string; name: string; listUrl: string; baseUrl: string; city: string; maxDetailRefs: number; titleFilter: RegExp; browserUa?: boolean }
const BROWSER_HEADERS = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept-Language": "zh-CN,zh;q=0.9" };
interface NoticeRef { title: string; url: string }

const DETAIL_BLOCK = /(本次|本届|大赛|竞赛|挑战赛|比赛|活动)[^。]{0,60}(时间|日程|安排|赛程)|报名(时间|截止|日期|方式|至)|截止(时间|日期)|决赛|初赛|线上|线下|奖金|奖励|一等奖|主办|承办/;

/** Extract notice links from a university list page, filtered by title keywords. */
export function extractNoticeRefs(html: string, listUrl: string, titleFilter: RegExp): NoticeRef[] {
  const out = new Map<string, NoticeRef>();
  for (const a of extractAnchors(html)) {
    const title = a.text.replace(/^[\s\u00a0\u3000]+|[\s\u00a0\u3000]+$/g, "");
    if (title.length < 8 || title.length > 90) continue;
    if (!/[\u4e00-\u9fff]/.test(title)) continue;
    if (!titleFilter.test(title)) continue;
    const url = absoluteUrl(a.href, listUrl);
    if (!url) continue;
    if (!url.startsWith("http")) continue;
    if (/(\.pdf|\.docx?|\.xlsx?|\.zip)(\?|$)/i.test(url)) continue;
    if (!out.has(url)) out.set(url, { title, url });
  }
  return [...out.values()];
}

export async function fetchUniversity(ctx: SourceContext): Promise<RecordDraft[]> {
  const sites = SOURCE.adapterConfig.sites as SiteCfg[];
  const drafts: RecordDraft[] = [];
  const now = ctx.now;
  for (const site of sites) {
    let html = "";
    try {
      const res = await fetchText(SOURCE.id, site.listUrl, { accept: "text/html", timeoutMs: 20000, headers: site.browserUa ? BROWSER_HEADERS : undefined });
      html = res.text;
    } catch (e) {
      ctx.log(`${site.id} list failed: ${(e as Error).message}`);
      continue;
    }
    const refs = extractNoticeRefs(html, site.listUrl, site.titleFilter).slice(0, site.maxDetailRefs);
    ctx.log(`${site.id}: ${refs.length} candidate notices`);
    for (const ref of refs) {
      let detailHtml = "";
      try {
        const res = await fetchText(SOURCE.id, ref.url, { accept: "text/html", timeoutMs: 20000, headers: site.browserUa ? BROWSER_HEADERS : undefined });
        detailHtml = res.text;
      } catch (e) {
        ctx.log(`${site.id} detail failed: ${ref.title.slice(0, 20)} — ${(e as Error).message}`);
        continue;
      }
      await politeDelay(250);
      const draft = buildDraft({ site, ref, detailHtml, now });
      if (draft) drafts.push(draft);
    }
  }
  ctx.log(`university: ${drafts.length} notice-derived events`);
  return drafts;
}

/** First meaningful sentence of the notice body, with a short source tag. */
function buildSummary(siteName: string, body: string): string {
  const first = body
    .split(/[。！？\n]/)
    .map((x) => x.replace(/\s+/g, " ").trim())
    .find((x) => x.length >= 12 && !/^[\|｜\-—\s]*$/.test(x) && !/(首页|公告通知|版权所有|ICP|技术支持|电子邮件)/.test(x));
  return `【${siteName.replace(/\s*通知公告$/, "")}】${(first ?? body.slice(0, 120)).slice(0, 160)}`;
}

function buildDraft({ site, ref, detailHtml, now }: { site: SiteCfg; ref: NoticeRef; detailHtml: string; now: Date }): RecordDraft | null {
  const text = stripTags(detailHtml);
  if (!DETAIL_BLOCK.test(text)) return null;
  // Publish date from URL (/article/2026/12/21/134724 or /tg/20261210/228451.html) or page meta
  let publishedAt: string | null = null;
  const m1 = ref.url.match(/\/article\/(\d{4})\/(\d{1,2})\/(\d{1,2})\//);
  const m2 = ref.url.match(/\/tg\/(\d{4})(\d{2})(\d{2})\//);
  if (m1) publishedAt = `${m1[1]}-${m1[2].padStart(2, "0")}-${m1[3].padStart(2, "0")}`;
  else if (m2) publishedAt = `${m2[1]}-${m2[2]}-${m2[3]}`;
  const metaDate = detailHtml.match(/(?:发布时间|发布日期|发表时间)[：:\s]*(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})/) ?? detailHtml.match(/<meta[^>]+name="(?:PubDate|publishdate|date)"[^>]+content="(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/i);
  if (!publishedAt && metaDate) publishedAt = `${metaDate[1]}-${metaDate[2].padStart(2, "0")}-${metaDate[3].padStart(2, "0")}`;

  // Body text: start from the notice title inside the page when possible (skips navigation chrome).
  const titlePos = text.indexOf(ref.title);
  let body = text.slice(titlePos >= 0 ? titlePos + ref.title.length : 0, (titlePos >= 0 ? titlePos + ref.title.length : 0) + 4000);
  // Drop the common "首页 新闻 公告通知 …" menu prefix if it survived.
  body = body.replace(/^[^。]{0,200}?公告通知\s*[|｜]?\s*/, "");
  const ex = extractEventFromArticle({ title: ref.title, summary: null, content: body, url: ref.url, publishedAt });
  if (!isExtractableEvent(ex)) return null;
  // Require an event-ish title (大赛/竞赛/挑战赛/黑客松/训练营) — pure "征集/项目申报" notices are not hackathons.
  if (!/大赛|竞赛|挑战赛|黑客松|黑客马拉松|编程马拉松|创新赛|创业赛|训练营|创客营/i.test(ref.title)) return null;
  // Require an event date (start) — a deadline alone cannot be shown as an event window on the calendar.
  if (!ex.startDate) return null;
  // Guard: real competition notices start a bit ahead; ignore anything whose deadline/start is ancient.
  const refDate = publishedAt ? Date.parse(publishedAt) : now.getTime();
  const startT = ex.startDate ? Date.parse(`${ex.startDate}T23:59:59Z`) : NaN;
  const dlT = ex.regDeadline ? Date.parse(`${ex.regDeadline}T23:59:59Z`) : NaN;
  const latest = Math.max(Number.isFinite(startT) ? startT : 0, Number.isFinite(dlT) ? dlT : 0);
  if (latest === 0 || latest < refDate - 400 * 86_400_000) return null;
  if (latest < now.getTime() - 30 * 86_400_000) return null; // too old
  // When the publish date is unknown, reject event dates that are already in the past (usually a sign-off date).
  if (!publishedAt && startT && startT < now.getTime() - 2 * 86_400_000) return null;

  const prize = prizeFromExtraction(ex.prizeRaw);
  // City: notice text often mentions the host city; else the campus city.
  const cityZh = ex.cityZh ?? site.city;
  const geoHook = cityZh ? resolveLocation(cityZh) : null;
  const isZh = true;
  return {
    sourceId: SOURCE.id,
    externalId: `${site.id}:${ref.url}`,
    sourceUrl: ref.url,
    applyUrl: ref.url,
    title: ref.title,
    summary: buildSummary(site.name, body),
    description: cleanText(body)?.slice(0, 2500) ?? null,
    organizer: site.name,
    organizerUrl: site.listUrl,
    startAt: ex.startDate ? `${ex.startDate}T00:00:00Z` : null,
    endAt: ex.endDate ? `${ex.endDate}T23:59:59Z` : null,
    startDate: ex.startDate,
    endDate: ex.endDate ?? ex.startDate,
    regDeadline: ex.regDeadline,
    deadlineKind: ex.regDeadline ? "registration" : "unknown",
    mode: ex.mode,
    cityZh: ex.cityZh ?? site.city,
    cityEn: geoHook?.cityEn ?? null,
    region: geoHook?.region ?? null,
    country: geoHook?.country ?? (cityZh ? "中国" : null),
    countryCode: geoHook?.countryCode ?? "CN",
    continent: geoHook?.continent ?? "asia",
    venue: null,
    lat: geoHook?.lat ?? null,
    lng: geoHook?.lng ?? null,
    geoConfidence: geoHook?.confidence ?? 0,
    prizeRaw: ex.prizeRaw,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    eligibilityRaw: /全校|本科生|研究生|在校|大学生|高校/.test(body) ? "面向高校学生（详见通知原文）" : null,
    feeRaw: ex.feeRaw,
    tracks: [],
    tags: ["高校通知", site.name],
    coverImage: null,
    sourceStatusRaw: publishedAt,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

/** Exposed for tests. */
export function _parseNoticeDate(text: string): string[] {
  return findDates(text, new Date().getUTCFullYear(), new Date().getUTCMonth() + 1).map((d) => d.ymd);
}

void toDateOnly;
void decodeEntities;

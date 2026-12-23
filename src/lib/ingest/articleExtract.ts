/**
 * Article → structured event extraction.
 *
 * Shared by the article-like semi-structured sources (掘金 / 微信公众号 / 高校通知页).
 * Articles are noisy: we only accept one when (a) the title reads like an event notice,
 * (b) the text carries at least one concrete date (event date or registration deadline),
 * and (c) it is not a recap / results announcement.
 * Everything is heuristic and auditable — callers keep the original URL as the source.
 */
import { CITIES } from "../geo";
import { parsePrizeText } from "../money";
import type { Mode } from "../taxonomy";

export interface ArticleInput {
  title: string;
  /** short description (og:description / brief_content) */
  summary?: string | null;
  /** longer plain-text body, optional */
  content?: string | null;
  url: string;
  author?: string | null;
  /** ISO publish timestamp when known (used to infer the year of month-day dates) */
  publishedAt?: string | null;
}

export interface ArticleExtraction {
  startDate: string | null;
  endDate: string | null;
  regDeadline: string | null;
  mode: Mode;
  cityZh: string | null;
  prizeRaw: string | null;
  feeRaw: string | null;
  isEventTitle: boolean;
  isRecap: boolean;
  confidence: number;
}

const EVENT_TITLE = /(黑客松|黑客马拉松|创客松|编程马拉松|hackathon|hack\s*day|创客大赛|创新大赛|创意大赛|创业大赛|挑战赛|挑战杯|大赛|竞赛|创新设计大赛|训练营|创客营|开发大赛|开发者大赛|AI\s*比赛|征集|选拔赛|锦标赛|马拉松|编程赛|算法赛|应用赛|创新创业)/i;
const RECAP = /(圆满(结束|落幕|收官|举办)|成功举办|顺利(举办|举行|落幕|收官)|落幕|收官|回顾|获奖名单|获奖作品|结果(公布|揭晓|公示|出炉)|评审结果|拟获奖|表彰|总结大会|冠军诞生|斩获|勇夺|喜获|取得佳绩|大赛结果|赛后|精彩(瞬间|回顾)|颁奖典礼)/;
const REGISTRATION_HINT = /(报名|参赛|参与|征集|作品提交|初赛|决赛|主办|承办|奖金|奖池|奖励|大赛|竞赛|挑战赛)/;
const NOT_AN_EVENT = /(放假|调课|招生|考试安排|奖学金|评选结果|公示名单|招聘|会议通知|讲座|报告会|党课|培训会|值班|安全|交通管制|资产自查|体检|缴费|报销)/;

const MONTHS_EN: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function ymd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function validDay(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

interface DateHit { ymd: string; index: number; hasYear: boolean; len: number }

/** Find date mentions in Chinese or ISO formats. Year-less dates inherit `baseYear` (roll forward if far past). */
export function findDates(text: string, baseYear: number, refMonth: number): DateHit[] {
  const hits: DateHit[] = [];
  // 2027年5月10日 / 2027-05-10 / 2027.5.10 / 2027/5/10
  const full = /(20\d{2})\s*[年.\/-]\s*(\d{1,2})\s*[月.\/-]\s*(\d{1,2})\s*[日号]?/g;
  let m: RegExpExecArray | null;
  while ((m = full.exec(text)) !== null) {
    const y = +m[1], mo = +m[2], d = +m[3];
    if (!validDay(y, mo, d)) continue;
    hits.push({ ymd: ymd(y, mo, d)!, index: m.index, hasYear: true, len: m[0].length });
  }
  // 5月10日 / 12月31日 / 3.13（无年份）
  const short = /(?<![\d年.\/-])(\d{1,2})\s*[月.\/-]\s*(\d{1,2})\s*[日号]?(?!\d)/g;
  while ((m = short.exec(text)) !== null) {
    const mo = +m[1], d = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    // Skip if it overlaps a full-date hit
    if (hits.some((h) => Math.abs(h.index - m!.index) <= 1)) continue;
    if (!validDay(baseYear, mo, d)) continue;
    let y = baseYear;
    if (mo < refMonth - 2) y = baseYear + 1; // a month already past → next year's edition
    hits.push({ ymd: ymd(y, mo, d)!, index: m.index, hasYear: false, len: m[0].length });
  }
  return hits.sort((a, b) => a.index - b.index);
}

function nearestDateAfter(text: string, keywordIndex: number, keywordLen: number, dates: DateHit[], maxGap = 22, sameLine = true): DateHit | null {
  const start = keywordIndex + keywordLen;
  for (const d of dates) {
    if (d.index < start) continue;
    const gap = d.index - start;
    if (gap > maxGap) return null; // dates are sorted by index → no later date can be closer
    if (sameLine && /[。\n；;]/.test(text.slice(start, d.index))) continue;
    return d;
  }
  return null;
}

/** Extract a date range around keywords like "活动时间". Prefers finals/event keywords over regional/registration ones. */
function dateRangeFrom(text: string, dates: DateHit[], keywords: RegExp): { start: string; end: string } | null {
  const re = new RegExp(keywords.source, "g");
  let m: RegExpExecArray | null;
  let best: { range: { start: string; end: string }; score: number } | null = null;
  const PRIORITY: [RegExp, number][] = [
    [/决赛|全国赛|总决赛|活动时间|比赛时间|大赛时间|赛事时间|举办时间|开赛时间|活动日期|赛事日期|比赛日期|活动将于|将于|举办日期/, 3],
    [/赛程|时间安排|比赛日程|初赛|培训/, 2],
    [/区域赛|选拔赛|报名/, 0.5],
  ];
  while ((m = re.exec(text)) !== null) {
    const after = m.index + m[0].length;
    const sameSentence = text.slice(after, after + 60);
    const boundary = sameSentence.search(/[。\n；;]/);
    const windowText = boundary >= 0 ? sameSentence.slice(0, boundary) : sameSentence;
    const local: DateHit[] = [];
    for (const d of dates) {
      if (d.index >= after && d.index < after + windowText.length + 1) local.push(d);
      if (local.length >= 2) break;
    }
    if (local.length === 0) continue;
    // "应在2027年5月10日前公布名单" is a cut-off, not an event date — skip such hits.
    const afterFirst = text.slice(local[0].index + local[0].len, local[0].index + local[0].len + 4);
    if (/^\s*前/.test(afterFirst) && !/^\s*(?:[-–—~至到]|\d)/.test(afterFirst)) continue;
    const startDate = local[0].ymd;
    let endDate = local[1]?.ymd ?? startDate;
    if (local.length === 2) {
      const tail2 = text.slice(local[1].index + local[1].len, local[1].index + local[1].len + 8);
      const m3 = tail2.match(/^\s*[-–—~至到]\s*(\d{1,2})\s*[日号]/);
      if (m3) {
        const y = +local[1].ymd.slice(0, 4), mo = +local[1].ymd.slice(5, 7), d2 = +m3[1];
        const cand = ymd(y, mo, d2);
        if (cand && cand >= local[1].ymd) endDate = cand;
      }
    } else {
      const tail = text.slice(local[0].index + local[0].len, local[0].index + local[0].len + 10);
      const m2 = tail.match(/^\s*[-–—~至到]+\s*(\d{1,2})\s*[日号]/);
      if (m2) {
        const y = +startDate.slice(0, 4), mo = +startDate.slice(5, 7), d2 = +m2[1];
        const cand = ymd(y, mo, d2);
        if (cand && cand >= startDate) endDate = cand;
      }
    }
    if (endDate < startDate) continue;
    let score = 1;
    for (const [pre, w] of PRIORITY) if (pre.test(m[0])) { score = w; break; }
    if (!best || score > best.score) best = { range: { start: startDate, end: endDate }, score };
  }
  return best?.range ?? null;
}

/** Extract a date range written with a dash between two dates in the same sentence, e.g. "2027年1月22日-24日". */
function genericRange(text: string, dates: DateHit[]): { start: string; end: string } | null {
  // 1) Two full dates joined by a dash / 至 / 到 with nothing else between them
  for (let i = 0; i < dates.length - 1; i++) {
    const a = dates[i], b = dates[i + 1];
    const between = text.slice(a.index + a.len, b.index);
    if (between.length <= 12 && /^[\s\-–—~至到]+$/.test(between)) return { start: a.ymd, end: b.ymd >= a.ymd ? b.ymd : a.ymd };
  }
  // 2) End part carries only a day number: "1月22日-24日" / "1月22日至24号"
  const dayOnly = text.match(/(20\d{2})?\s*(?:年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?\s*[-–—~至到]+\s*(\d{1,2})\s*[日号]/);
  if (dayOnly && dayOnly.index !== undefined) {
    const hit = dates.find((d) => d.index >= dayOnly.index! && d.index < dayOnly.index! + 8);
    if (hit) {
      const y = +hit.ymd.slice(0, 4), mo = +dayOnly[2], d2 = +dayOnly[4];
      if (validDay(y, mo, d2)) {
        const e = ymd(y, mo, d2)!;
        if (e >= hit.ymd) return { start: hit.ymd, end: e };
      }
    }
  }
  return null;
}

function findCity(text: string): string | null {
  // Longest Chinese city name wins; skip city names that are substrings of common words (rare).
  let best: string | null = null;
  for (const c of CITIES) {
    if (c.zh.length < 2) continue;
    if (text.includes(c.zh) && (!best || c.zh.length > best.length)) best = c.zh;
  }
  return best;
}

/** City mentioned in the title (e.g. "…要来上海了") beats a city mentioned only in the recap body. */
function findTitleCity(title: string): string | null {
  // Destination markers in Chinese event titles: "来到上海", "来上海了", "· 上海站", "上海站", "｜上海".
  const markRe = /(?:来到|来|到|在|·|｜|丨|—|-|：|:)\s*([\u4e00-\u9fff]{2,6})/g;
  const found: { zh: string; index: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = markRe.exec(title)) !== null) {
    const run = m[1];
    // Match a city as a prefix of the captured run ("上海了" → 上海), longest first.
    const hit = CITIES.filter((c) => c.zh.length >= 2 && run.startsWith(c.zh)).sort((x, y) => y.zh.length - x.zh.length)[0];
    if (hit) found.push({ zh: hit.zh, index: m.index });
  }
  if (found.length > 0) return found[found.length - 1].zh; // the last mentioned city is the destination
  return findCity(title);
}

export function extractEventFromArticle(input: ArticleInput): ArticleExtraction {
  const title = (input.title ?? "").trim();
  const summary = (input.summary ?? "").trim();
  const content = (input.content ?? "").trim();
  const text = [summary, content].filter(Boolean).join("\n");
  const all = `${title}\n${text}`;

  const titleHasEvent = EVENT_TITLE.test(title);
  const recap = RECAP.test(title) || RECAP.test(summary.slice(0, 80));
  const blocked = NOT_AN_EVENT.test(title) && !/大赛|竞赛|挑战赛|黑客松|hackathon/i.test(title);

  const pub = input.publishedAt ? new Date(input.publishedAt) : null;
  const now = new Date();
  const baseYear = pub && !Number.isNaN(pub.getTime()) ? pub.getFullYear() : now.getFullYear();
  const refMonth = pub && !Number.isNaN(pub.getTime()) ? pub.getMonth() + 1 : now.getMonth() + 1;

  const allDates = findDates(all, baseYear, refMonth);
  // A notice cannot announce an event that already started: drop dates earlier than the publish date
  // (minus 2 days). This removes sign-off dates ("教务处 2026年12月9日") and stale references.
  const refIso = pub && !Number.isNaN(pub.getTime()) ? new Date(pub.getTime() - 2 * 86_400_000).toISOString().slice(0, 10) : null;
  const dates = refIso ? allDates.filter((d) => d.ymd >= refIso) : allDates;

  // Registration deadline: keywords followed by a date within a short gap.
  let regDeadline: string | null = null;
  const dlRe = /(报名截止(?:时间|日期)?|报名时间[：:]?|报名至|报名(?:日期)?[：:]|截止报名(?:时间)?|截止(?:时间|日期)|deadline|截止至|的作品提交截止|提交截止(?:时间)?|报名将于)/gi;
  let dm: RegExpExecArray | null;
  while ((dm = dlRe.exec(all)) !== null) {
    const after = all.slice(dm.index + dm[0].length, dm.index + dm[0].length + 40);
    // zero-width lookahead workaround for "报名截止" followed by a date
    const hit = nearestDateAfter(all, dm.index, dm[0].length, dates, 26, false);
    if (hit) {
      if (!regDeadline) regDeadline = hit.ymd;
      break;
    }
    // "即日起至2026年12月31日" / "报名至 12月31日"
    const till = after.match(/^\s*(?:至|到|为|：|:|-)?\s*(20\d{2})?/);
    if (till) continue;
  }
  if (!regDeadline) {
    const m = all.match(/(?:即日起|报名|提交)[^。\n]{0,16}?(?:至|到)\s*(20\d{2}[年.\/-]\d{1,2}[月.\/-]\d{1,2}[日号]?|\d{1,2}月\d{1,2}[日号])/);
    if (m) {
      const d = findDates(m[1], baseYear, refMonth)[0];
      if (d) regDeadline = d.ymd;
    }
  }

  // Event dates: keywords first, then any explicit range in the text.
  let range = dateRangeFrom(all, dates, /(活动时间|比赛时间|大赛时间|赛事时间|决赛时间|决赛|举办时间|开赛时间|活动日期|赛事日期|比赛日期|时间安排|赛程|举办日期|培训时间|初赛时间|比赛日程|活动将于|将于)/);
  if (!range) range = genericRange(all, dates);
  // A range whose start equals the registration deadline is not an event window.
  if (range && regDeadline && range.start === regDeadline) range = null;

  // Single-date notices: "2027年3.13 … 这场大型恋爱实验将来到上海" — one date is the event day itself.
  const uniqueYmd = [...new Set(dates.map((d) => d.ymd))];
  if (!range && uniqueYmd.length === 1 && uniqueYmd[0] !== regDeadline && uniqueYmd[0] >= (refIso ?? "0000-00-00")) {
    range = { start: uniqueYmd[0], end: uniqueYmd[0] };
  }
  // Strip a deadline-like date from being mistaken for the event start when it is the only date.
  if (!range && regDeadline) {
    const others = dates.filter((d) => d.ymd !== regDeadline);
    if (others.length > 0) {
      const future = others.filter((d) => d.ymd > regDeadline!);
      if (future.length > 0) {
        range = { start: future[0].ymd, end: future[1]?.ymd && future[1].ymd >= future[0].ymd ? future[1].ymd : future[0].ymd };
      }
    }
  }
  // If the "deadline" we found is actually after the event start (e.g. "作品提交截止" post-event), keep it only if it's later than start.
  if (range && regDeadline && regDeadline < range.start) {
    // fine: registration deadline before the event
  }

  // Mode
  let mode: Mode = "unknown";
  if (/线上(赛|举行|举办|进行|参赛|报名|黑客松|比赛|初赛|决赛)|网络赛|云端|远程|online/i.test(all)) mode = "online";
  if (/线下|现场|决赛(地点|在|于)|校赛|校园|体育馆|报告厅|会议室|举办地点|比赛地点/.test(all)) mode = "offline";
  if (/线上线下|线上\+线下|线上与线下|线上及线下|hybrid/i.test(all)) mode = "hybrid";
  if (mode === "unknown" && /(校赛|校园|全校|本科生|研究生|学院|校内|大学生)/.test(all)) mode = "offline";

  const cityZh = findTitleCity(title) ?? findCity(all);

  // Prize
  let prizeRaw: string | null = null;
  const pm = all.match(/(?:总奖池|奖金总额|总奖金|奖金|奖池|奖品|奖励)[^。\n]{0,28}/);
  if (pm) prizeRaw = pm[0].trim().slice(0, 80);

  // Fee
  let feeRaw: string | null = null;
  if (/免费参加|免费报名|不收费|不收取报名费|免报名费|0\s*报名费/.test(all)) feeRaw = "免费参加";
  else {
    const fm = all.match(/报名费[^。\n]{0,20}/);
    if (fm) feeRaw = fm[0].trim();
  }

  const hasDate = !!(range || regDeadline);
  const relevant = titleHasEvent && REGISTRATION_HINT.test(all);
  let confidence = 0;
  if (titleHasEvent) confidence += 0.4;
  if (range) confidence += 0.3;
  if (regDeadline) confidence += 0.2;
  if (REGISTRATION_HINT.test(title + summary)) confidence += 0.1;

  return {
    startDate: range?.start ?? null,
    endDate: range?.end ?? null,
    regDeadline,
    mode,
    cityZh,
    prizeRaw,
    feeRaw,
    isEventTitle: titleHasEvent && relevant && !blocked,
    isRecap: recap,
    confidence: Math.round(Math.min(1, confidence) * 100) / 100,
  };
}

/** Convenience: should this article become an event record? */
export function isExtractableEvent(ex: ArticleExtraction): boolean {
  return ex.isEventTitle && !ex.isRecap && (ex.startDate !== null || ex.regDeadline !== null);
}

/** Shared helper: convert the extraction's prize raw text into parsed CNY numbers for a draft. */
export function prizeFromExtraction(prizeRaw: string | null): { amount: number | null; currency: string | null; cny: number | null } {
  const p = parsePrizeText(prizeRaw, "CNY");
  return { amount: p.amount, currency: p.currency, cny: p.cny };
}

export { MONTHS_EN };

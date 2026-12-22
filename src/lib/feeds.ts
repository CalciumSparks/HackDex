/**
 * Feed builders: RSS 2.0, Atom 1.0, iCalendar (RFC 5545) and JSON Feed 1.1.
 *
 * Everything that comes from the index — titles, organizers, summaries, prize text — is
 * untrusted data: it is escaped for the target format (XML entities, ICS text escapes,
 * JSON.stringify) and stripped of control / invalid characters before it reaches the wire.
 *
 * No Node-only imports at module top level except `Buffer` inside the ICS folding helper
 * (available in Node and the Edge runtime alike); the route handlers run on Node.
 */
import type { EventView } from "./types";
import { formatBeijing, formatDateRangeZh } from "./dates";
import { formatCny } from "./money";
import { categoryLabel } from "./taxonomy";
import { feeLabel, statusLabel } from "./format";

export interface BuiltFeed {
  body: string;
  contentType: string;
}

export const FEED_CONTENT_TYPES = {
  rss: "application/rss+xml; charset=utf-8",
  atom: "application/atom+xml; charset=utf-8",
  ics: "text/calendar; charset=utf-8",
  json: "application/feed+json; charset=utf-8",
} as const;

export interface FeedMeta {
  /** Feed title (escaped by each builder — may contain user query text). */
  title: string;
  /** Feed description / subtitle. */
  description: string;
  /** Human-facing page URL this feed represents (e.g. https://site/?category=ai). */
  link: string;
  /** Canonical URL of this feed (self link). Falls back to `${baseUrl}/api/feeds`. */
  feedUrl?: string;
  /** Public origin without trailing slash. */
  baseUrl: string;
  /** Clock used for lastBuildDate / DTSTAMP / fallbacks. */
  now?: Date;
}

export interface FeedInput extends FeedMeta {
  items: EventView[];
}

// ---------------------------------------------------------------------------
// Sanitising + escaping
// ---------------------------------------------------------------------------

/** Remove characters that are invalid in XML 1.0 / ICS and lone UTF-16 surrogates. */
export function sanitizeText(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
}

/** XML-escape text or attribute values. Input is sanitised first. */
export function escapeXml(input: string | null | undefined): string {
  return sanitizeText(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** RFC 5545 TEXT escaping: backslash, semicolon, comma, newline. */
export function escapeIcsText(input: string | null | undefined): string {
  return sanitizeText(input)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function clamp(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return t.slice(0, Math.max(0, max - 1)).trimEnd() + "…";
}

// ---------------------------------------------------------------------------
// Event → shared item projection
// ---------------------------------------------------------------------------

function base(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export function eventUrl(baseUrl: string, e: Pick<EventView, "slug">): string {
  return `${base(baseUrl)}/events/${encodeURIComponent(e.slug)}`;
}

function parseTime(v: string | null | undefined): Date | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t);
}

/** The most meaningful publication timestamp: registration deadline, else start, else updated_at. */
export function eventDate(e: Pick<EventView, "reg_deadline" | "start_at" | "start_date" | "updated_at">): Date {
  const direct = parseTime(e.reg_deadline) ?? parseTime(e.start_at);
  if (direct) return direct;
  if (e.start_date && /^\d{4}-\d{2}-\d{2}$/.test(e.start_date.slice(0, 10))) {
    const d = parseTime(`${e.start_date.slice(0, 10)}T00:00:00Z`);
    if (d) return d;
  }
  return parseTime(e.updated_at) ?? new Date(0);
}

function eventModified(e: Pick<EventView, "updated_at" | "last_verified_at" | "reg_deadline" | "start_at" | "start_date">): Date {
  return parseTime(e.updated_at) ?? parseTime(e.last_verified_at) ?? eventDate(e);
}

function deadlineText(e: EventView): string | null {
  if (!e.reg_deadline) return null;
  const t = parseTime(e.reg_deadline);
  if (!t) return null;
  // Date-only deadlines are stored at 23:59:59Z (= 次日 07:59 北京时间); show the calendar date.
  const iso = e.reg_deadline;
  const dateOnly = /T23:59:59(\.000)?Z$/.test(iso) || /T00:00:00(\.000)?Z$/.test(iso);
  return dateOnly ? `报名截止 ${formatBeijing(iso)}` : `报名截止 ${formatBeijing(iso, true)}`;
}

function prizeText(e: EventView): string | null {
  if (e.prize_cny !== null && e.prize_cny > 0) return `奖金约 ¥${formatCny(e.prize_cny)}`;
  if (e.prize_raw && e.prize_raw.trim()) return `奖金：${clamp(e.prize_raw, 48)}`;
  return null;
}

function feeText(e: EventView): string | null {
  const f = feeLabel(e);
  if (f.kind === "free") return "免费参加";
  if (f.kind === "paid") return `报名费 ${f.text}`;
  return null;
}

function statusText(e: EventView): string {
  const label = statusLabel(e.status);
  if (e.days_left !== null && e.days_left >= 0 && (e.status === "open" || e.status === "closing_soon" || e.status === "upcoming")) {
    return `${label}（还剩 ${e.days_left} 天）`;
  }
  return label;
}

/** "主办方 · 日期 · 截止 · 奖金 · 报名费 · 状态" — used in RSS descriptions and calendar notes. */
export function eventDescription(e: EventView): string {
  const parts = [
    e.organizer ?? null,
    e.start_date || e.end_date ? formatDateRangeZh(e.start_date, e.end_date) : null,
    deadlineText(e),
    prizeText(e),
    feeText(e),
    statusText(e),
  ].filter((x): x is string => !!x && x.length > 0);
  if (e.summary && e.summary.trim()) parts.push(clamp(e.summary, 180));
  return parts.join(" · ");
}

function categoryTags(e: EventView): { slug: string; label: string }[] {
  return e.categories.map((slug) => ({ slug, label: categoryLabel(slug).zh }));
}

// ---------------------------------------------------------------------------
// RSS 2.0
// ---------------------------------------------------------------------------

export function buildRss(input: FeedInput): BuiltFeed {
  const now = input.now ?? new Date();
  const b = base(input.baseUrl);
  const self = input.feedUrl ?? `${b}/api/feeds/rss`;
  const link = input.link || `${b}/`;
  const items = input.items;
  const lastBuild = items.length > 0 ? new Date(Math.max(...items.map((e) => eventDate(e).getTime()))) : now;

  const itemXml = items
    .map((e) => {
      const url = eventUrl(b, e);
      const cats = categoryTags(e)
        .map((c) => `      <category>${escapeXml(c.label)}</category>`)
        .join("\n");
      return [
        "    <item>",
        `      <title>${escapeXml(e.title)}</title>`,
        `      <link>${escapeXml(url)}</link>`,
        `      <guid isPermaLink="false">hackdex-event-${e.id}</guid>`,
        `      <pubDate>${eventDate(e).toUTCString()}</pubDate>`,
        `      <description>${escapeXml(eventDescription(e))}</description>`,
        cats,
        "    </item>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(input.title)}</title>
    <link>${escapeXml(link)}</link>
    <atom:link href="${escapeXml(self)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(input.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuild.toUTCString()}</lastBuildDate>
    <generator>HackDex</generator>
    <ttl>60</ttl>
${itemXml}${itemXml ? "\n" : ""}  </channel>
</rss>
`;
  return { body, contentType: FEED_CONTENT_TYPES.rss };
}

// ---------------------------------------------------------------------------
// Atom 1.0
// ---------------------------------------------------------------------------

export function buildAtom(input: FeedInput): BuiltFeed {
  const now = input.now ?? new Date();
  const b = base(input.baseUrl);
  const self = input.feedUrl ?? `${b}/api/feeds/atom`;
  const link = input.link || `${b}/`;
  const items = input.items;
  const updated = items.length > 0 ? new Date(Math.max(...items.map((e) => eventModified(e).getTime()))) : now;

  const entries = items
    .map((e) => {
      const url = eventUrl(b, e);
      const cats = categoryTags(e)
        .map((c) => `    <category term="${escapeXml(c.slug)}" label="${escapeXml(c.label)}" />`)
        .join("\n");
      return [
        "  <entry>",
        `    <title>${escapeXml(e.title)}</title>`,
        `    <link rel="alternate" type="text/html" href="${escapeXml(url)}" />`,
        `    <id>${escapeXml(url)}</id>`,
        `    <published>${eventDate(e).toISOString()}</published>`,
        `    <updated>${eventModified(e).toISOString()}</updated>`,
        `    <summary type="text">${escapeXml(eventDescription(e))}</summary>`,
        cats,
        "  </entry>",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-CN">
  <title>${escapeXml(input.title)}</title>
  <subtitle>${escapeXml(input.description)}</subtitle>
  <link rel="alternate" type="text/html" href="${escapeXml(link)}" />
  <link rel="self" type="application/atom+xml" href="${escapeXml(self)}" />
  <id>${escapeXml(self)}</id>
  <updated>${updated.toISOString()}</updated>
  <author><name>HackDex</name><uri>${escapeXml(b)}</uri></author>
  <generator uri="${escapeXml(b)}" version="1.0">HackDex</generator>
${entries}${entries ? "\n" : ""}</feed>
`;
  return { body, contentType: FEED_CONTENT_TYPES.atom };
}

// ---------------------------------------------------------------------------
// iCalendar (RFC 5545)
// ---------------------------------------------------------------------------

/** YYYY-MM-DD → YYYYMMDD (date-only ICS value). Returns null on malformed input. */
function icsDate(ymd: string | null | undefined): string | null {
  if (!ymd) return null;
  const m = ymd.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3]}`;
}

/** Date-only ICS value → UTC midnight + 1 day (DTEND is exclusive per RFC 5545). */
function icsNextDay(ymd: string): string | null {
  const m = ymd.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + 86_400_000;
  const d = new Date(t);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** ISO timestamp → UTC basic format YYYYMMDDTHHMMSSZ. */
function icsUtc(iso: string | null | undefined): string | null {
  const d = parseTime(iso);
  if (!d) return null;
  return d.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");
}

/**
 * Fold a single logical content line at 75 octets (UTF-8 aware), CRLF + single space
 * continuation per RFC 5545 §3.1. Never splits a multi-byte character.
 */
export function foldIcsLine(line: string): string {
  const FIRST = 75;
  const CONT = 75; // includes the leading space
  if (Buffer.byteLength(line, "utf8") <= FIRST) return line;
  const parts: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = FIRST;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch, "utf8");
    if (curBytes + bytes > limit && cur.length > 0) {
      parts.push(cur);
      cur = " ";
      curBytes = 1;
      limit = CONT;
    }
    cur += ch;
    curBytes += bytes;
  }
  if (cur) parts.push(cur);
  return parts.join("\r\n");
}

export interface IcsOptions {
  calendarName?: string;
  description?: string;
  now?: Date;
}

/**
 * VCALENDAR with one VEVENT per dated event.
 *  - start_at present → UTC DATE-TIME (DTSTART…Z); DTEND = end_at, else end_date 23:59:59Z, else +1 day
 *  - start_at absent  → all-day DTSTART;VALUE=DATE = start_date; DTEND = next day of end_date ?? start_date
 *  - events with neither start_at nor start_date are skipped (a VEVENT requires DTSTART)
 */
export function buildIcs(events: EventView[], baseUrl: string, opts: IcsOptions = {}): BuiltFeed {
  const now = opts.now ?? new Date();
  const b = base(baseUrl);
  const stamp = icsUtc(now.toISOString())!;
  const calName = opts.calendarName ?? "HackDex 黑客松";
  const calDesc = opts.description ?? "HackDex 聚合的黑客松与 AI 赛事（截止时间与活动日期以主办方官方页面为准）";

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HackDex//Hackathon Aggregator//ZH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-CALDESC:${escapeIcsText(calDesc)}`,
    "X-WR-TIMEZONE:Asia/Shanghai",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];

  for (const e of events) {
    const startUtc = icsUtc(e.start_at);
    const endUtc = icsUtc(e.end_at);
    let dtStart: string;
    let dtEnd: string | null;

    if (startUtc) {
      dtStart = `DTSTART:${startUtc}`;
      const startMs = Date.parse(e.start_at!);
      let endIso: string | null = null;
      if (endUtc && Date.parse(e.end_at!) > startMs) {
        endIso = endUtc;
      } else {
        const endDate = icsDate(e.end_date);
        if (endDate && Date.parse(`${e.end_date!.slice(0, 10)}T23:59:59Z`) > startMs) {
          endIso = `${endDate}T235959Z`;
        } else {
          // Missing / inconsistent end → give the event a sensible one-day span.
          endIso = new Date(startMs + 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "");
        }
      }
      dtEnd = `DTEND:${endIso}`;
    } else {
      const sd = icsDate(e.start_date);
      if (!sd) continue; // no date at all → cannot place on a calendar
      dtStart = `DTSTART;VALUE=DATE:${sd}`;
      let ed = icsDate(e.end_date) ?? sd;
      if (ed < sd) ed = sd; // inconsistent end date → treat as single-day event
      dtEnd = `DTEND;VALUE=DATE:${icsNextDay(ed) ?? sd}`;
    }

    const descParts = [eventDescription(e)];
    const apply = e.apply_url ?? e.official_url;
    if (apply && /^https?:\/\//i.test(apply)) descParts.push(`报名 / 官网：${apply}`);
    const desc = clamp(descParts.join("\n"), 300);

    lines.push(
      "BEGIN:VEVENT",
      `UID:hackdex-${e.id}@hackdex`,
      `DTSTAMP:${stamp}`,
      dtStart,
      dtEnd,
      `SUMMARY:${escapeIcsText(e.title)}`,
      `URL:${eventUrl(b, e)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      `STATUS:CONFIRMED`,
      `TRANSP:OPAQUE`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  const body = lines.map(foldIcsLine).join("\r\n") + "\r\n";
  return { body, contentType: FEED_CONTENT_TYPES.ics };
}

// ---------------------------------------------------------------------------
// JSON Feed 1.1
// ---------------------------------------------------------------------------

export function buildJsonFeed(input: FeedInput): BuiltFeed {
  const now = input.now ?? new Date();
  const b = base(input.baseUrl);
  const self = input.feedUrl ?? `${b}/api/feeds/json`;
  const link = input.link || `${b}/`;

  const items = input.items.map((e) => {
    const url = eventUrl(b, e);
    const desc = eventDescription(e);
    return {
      id: `hackdex-event-${e.id}`,
      url,
      title: e.title,
      title_alt: e.title_alt,
      summary: e.summary ? clamp(e.summary, 280) : desc,
      content_text: desc,
      date_published: eventDate(e).toISOString(),
      date_modified: eventModified(e).toISOString(),
      tags: categoryTags(e).map((c) => c.label),
      language: e.locale === "zh" ? "zh-CN" : "en",
      _hackdex: {
        slug: e.slug,
        organizer: e.organizer,
        status: e.status,
        days_left: e.days_left,
        mode: e.mode,
        city: e.city,
        country: e.country,
        country_code: e.country_code,
        start_date: e.start_date,
        end_date: e.end_date,
        start_at: e.start_at,
        end_at: e.end_at,
        reg_deadline: e.reg_deadline,
        deadline_kind: e.deadline_kind,
        prize_raw: e.prize_raw,
        prize_cny: e.prize_cny,
        cost: e.cost,
        fee_amount: e.fee_amount,
        fee_currency: e.fee_currency,
        fee_cny: e.fee_cny,
        fee_per_team: e.fee_per_team,
        categories: e.categories,
        eligibility: e.eligibility,
        official_url: e.official_url,
        apply_url: e.apply_url,
        cover_image: e.cover_image,
        source_count: e.source_count,
        last_verified_at: e.last_verified_at,
      },
    };
  });

  const doc = {
    version: "https://jsonfeed.org/version/1.1",
    title: input.title,
    home_page_url: link,
    feed_url: self,
    description: input.description,
    language: "zh-CN",
    authors: [{ name: "HackDex", url: b }],
    _hackdex_generated_at: now.toISOString(),
    items,
  };

  return { body: JSON.stringify(doc, null, 1), contentType: FEED_CONTENT_TYPES.json };
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

export type FeedKindName = "rss" | "atom" | "ics" | "json";

export const FEED_KINDS_LIST: readonly FeedKindName[] = ["rss", "atom", "ics", "json"] as const;

export function isFeedKindName(k: string): k is FeedKindName {
  return (FEED_KINDS_LIST as readonly string[]).includes(k);
}

export function buildFeed(kind: FeedKindName, input: FeedInput): BuiltFeed {
  switch (kind) {
    case "rss":
      return buildRss(input);
    case "atom":
      return buildAtom(input);
    case "ics":
      return buildIcs(input.items, input.baseUrl, { calendarName: input.title, description: input.description, now: input.now });
    case "json":
      return buildJsonFeed(input);
  }
}


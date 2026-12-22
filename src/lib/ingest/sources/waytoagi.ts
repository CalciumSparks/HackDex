import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso } from "../../dates";
import { parsePrizeText } from "../../money";
import { cleanText } from "../normalize";
import type { Mode } from "../../taxonomy";

/**
 * WaytoAGI Events (events.waytoagi.com) — the community activity calendar of the
 * WaytoAGI AI community (通往AGI之路). It is mostly meetups / salons / conferences,
 * with a subset of hackathons, AI contests and creator challenges ("黑客松 / 大赛 /
 * 挑战赛 / 赏金计划"). We keep only that hackathon-like subset (active + recently ended).
 *
 * Data path (all robots-allowed):
 *   1. `GET /api/events` — explicitly whitelisted in robots.txt (`Allow: /api/events$`);
 *      returns every event (~275) as JSON: id, title, date/endDate, eventKind,
 *      eventMode, tags, city/venue/lat/lng, organizerName, externalRegUrl, timeStatus.
 *   2. `GET /events/<id>` (308 → canonical slug URL) — the public event page embeds a
 *      schema.org `Event` JSON-LD (precise start/end with +08:00, Place geo, organizer)
 *      and the full event introduction as a rendered markdown tree inside the RSC
 *      flight payload (the JSON-LD description itself is truncated to 500 chars).
 *      The page also carries the external registration link (`click_register` CTA)
 *      and the platform's own "报名截止" registration-deadline field.
 */
export const SOURCE: SourceDef = {
  id: "waytoagi",
  name: "WaytoAGI 活动日历",
  kind: "api",
  homepage: "https://events.waytoagi.com/",
  fetchIntervalMinutes: 720,
  trustWeight: 0.78,
  robotsPolicy:
    "robots.txt: `Allow: /`, `Allow: /api/events$` (explicitly whitelisted), `Disallow: /api` (all other API paths). One GET of /api/events plus the public /events/<id> pages for the ~10 hackathon-like active events (0.35s apart). No console/host/user API is touched.",
  adapterConfig: {
    eventsUrl: "https://events.waytoagi.com/api/events",
    detailUrl: "https://events.waytoagi.com/events/{id}",
    detailDelayMs: 350,
    note: "JSON list + per-event HTML detail. Event pages carry schema.org Event JSON-LD (startDate/endDate with +08:00, Place geo, organizer) and the full markdown introduction in the Next.js RSC flight; '报名截止' block is in Asia/Shanghai time.",
  },
};

interface WtApiEvent {
  id: string;
  title: string;
  city?: string | null;
  date?: string | null;
  endDate?: string | null;
  time?: string | null;
  venue?: string | null;
  createdAt?: string | null;
  timeStatus?: string | null;
  eventKind?: string | null;
  eventMode?: string | null;
  tags?: string[] | null;
  capacity?: number | null;
  cover?: string | null;
  externalRegUrl?: string | null;
  origin?: string | null;
  regMode?: string | null;
  organizerName?: string | null;
  lat?: number | null;
  lng?: number | null;
  full?: boolean;
}

interface WtApiResponse {
  ok?: boolean;
  items?: WtApiEvent[];
}

interface LdPlace {
  "@type"?: string;
  name?: string;
  url?: string;
  address?: { addressLocality?: string; streetAddress?: string } | string;
  geo?: { latitude?: number | string; longitude?: number | string };
}

interface LdEvent {
  "@type"?: string;
  name?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  eventAttendanceMode?: string;
  eventStatus?: string;
  location?: LdPlace | LdPlace[];
  organizer?: { name?: string } | string;
  image?: string | string[];
  url?: string;
}

export interface WtDetail {
  ld: LdEvent | null;
  /** Full introduction text extracted from the RSC prose tree ('' when absent). */
  description: string;
  /** External registration CTA (`click_register` link), when the host uses an external form. */
  applyUrl: string | null;
  /** "报名截止" value in Asia/Shanghai wall time ("YYYY-MM-DD HH:mm"), converted to ISO. */
  regDeadline: string | null;
}

const DAY_MS = 86_400_000;

/** Titles/tags that make an event hackathon-like. `eventKind === "hackathon"` is always kept. */
const CONTEST_RE = /黑客松|hackathon|hack\s*day|大赛|挑战赛|竞赛|赛事|比赛|悬赏|赏金|bounty|征集|创造营|实战季|共创计划|\bhack\b/i;

export function isRelevantEvent(it: WtApiEvent): boolean {
  if (it.eventKind === "hackathon") return true;
  const text = `${it.title ?? ""} ${(it.tags ?? []).join(" ")}`;
  return CONTEST_RE.test(text);
}

export function isActiveOrRecent(it: WtApiEvent, nowMs: number): boolean {
  if (it.timeStatus !== "ended") return true;
  const end = parseLocalDate(it.endDate || it.date);
  return end !== null && end + 2 * DAY_MS >= nowMs;
}

export async function fetchWaytoagi(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.eventsUrl as string, { accept: "application/json" });
  let data: WtApiResponse;
  try {
    data = JSON.parse(res.text) as WtApiResponse;
  } catch {
    throw new Error("waytoagi: /api/events did not return JSON");
  }
  if (data.ok === false) throw new Error("waytoagi: /api/events returned ok=false");
  const items = Array.isArray(data.items) ? data.items : [];
  if (items.length === 0) throw new Error("waytoagi: /api/events returned no items");

  const nowMs = ctx.now.getTime();
  const selected = items.filter((it) => !!it.id && !!it.title && isRelevantEvent(it) && isActiveOrRecent(it, nowMs));
  ctx.log(`waytoagi: ${items.length} events in API, ${selected.length} hackathon-like active/recent kept`);

  const detailUrl = SOURCE.adapterConfig.detailUrl as string;
  const delayMs = Number(SOURCE.adapterConfig.detailDelayMs ?? 350);
  const out: RecordDraft[] = [];
  for (let i = 0; i < selected.length; i++) {
    const it = selected[i];
    let detail: WtDetail | null = null;
    try {
      const url = detailUrl.replace("{id}", encodeURIComponent(it.id));
      const page = await fetchText(SOURCE.id, url, { accept: "text/html" });
      detail = parseEventDetail(page.text);
    } catch (e) {
      ctx.log(`waytoagi detail ${it.id} failed: ${(e as Error).message}`);
    }
    out.push(mapEvent(it, detail, ctx.now));
    if (i < selected.length - 1) await politeDelay(delayMs);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Event detail page parsing (RSC flight: JSON-LD Event + prose tree + CTA + deadline)
// ---------------------------------------------------------------------------

/** Concatenate every `self.__next_f.push([1,"..."])` string chunk of a Next.js App Router page. */
export function decodeFlight(html: string): string {
  const marker = 'self.__next_f.push([1,"';
  let out = "";
  let pos = 0;
  while (true) {
    const i = html.indexOf(marker, pos);
    if (i === -1) break;
    let k = i + marker.length;
    const start = k;
    let esc = false;
    while (k < html.length) {
      const c = html[k];
      if (esc) {
        esc = false;
        k++;
        continue;
      }
      if (c === "\\") {
        esc = true;
        k++;
        continue;
      }
      if (c === '"') break;
      k++;
    }
    try {
      out += JSON.parse(`"${html.slice(start, k)}"`) as string;
    } catch {
      /* malformed chunk: skip */
    }
    pos = k + 1;
  }
  return out;
}

/** Balanced-brace scanner starting at a `{`. */
function scanJsonObject(s: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return s.slice(start, k + 1);
    }
  }
  return null;
}

/** Pull the `@type: Event` JSON-LD object out of the RSC flight (serialized as `NN:Txxxx,{...}`). */
export function extractLdEvent(flight: string): LdEvent | null {
  let idx = 0;
  while ((idx = flight.indexOf(":T", idx)) !== -1) {
    let k = idx + 2;
    while (k < flight.length && /[0-9a-f]/.test(flight[k])) k++;
    if (flight[k] === ",") {
      k++;
      if (flight[k] === "{") {
        const text = scanJsonObject(flight, k);
        if (text) {
          try {
            const obj = JSON.parse(text) as LdEvent;
            if (obj && obj["@type"] === "Event") return obj;
          } catch {
            /* not JSON: continue scanning */
          }
        }
      }
    }
    idx += 2;
  }
  return null;
}

/** Parse `id:payload` rows of the RSC flight into a map (only rows whose payload is JSON). */
function buildRows(flight: string): Map<string, unknown> {
  const rows = new Map<string, unknown>();
  for (const ln of flight.split("\n")) {
    const m = ln.match(/^([0-9a-f]+):(.*)$/);
    if (!m) continue;
    try {
      rows.set(m[1], JSON.parse(m[2]));
    } catch {
      /* module reference rows (I[...], "text", etc.) are not JSON */
    }
  }
  return rows;
}

const PROSE_CLASS_RE = /prose prose/;
const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "tr", "table", "div"]);

function findProseProps(rows: Map<string, unknown>): { children?: unknown } | null {
  function find(v: unknown, depth: number): { children?: unknown } | null {
    if (depth > 80 || !v || typeof v !== "object") return null;
    if (Array.isArray(v)) {
      if (
        v[0] === "$" &&
        v[3] &&
        typeof v[3] === "object" &&
        typeof (v[3] as { className?: unknown }).className === "string" &&
        PROSE_CLASS_RE.test((v[3] as { className: string }).className)
      ) {
        return v[3] as { children?: unknown };
      }
      for (const x of v) {
        if (x && typeof x === "object") {
          const r = find(x, depth + 1);
          if (r) return r;
        }
      }
    } else {
      for (const k of Object.keys(v as Record<string, unknown>)) {
        const child = (v as Record<string, unknown>)[k];
        if (child && typeof child === "object") {
          const r = find(child, depth + 1);
          if (r) return r;
        }
      }
    }
    return null;
  }
  for (const v of rows.values()) {
    const r = find(v, 0);
    if (r) return r;
  }
  return null;
}

/** Walk the rendered markdown React tree (element refs `["$", tag, key, props]`, lazy refs `$L<id>`). */
function proseToText(props: { children?: unknown }, rows: Map<string, unknown>): string {
  const deref = (x: unknown): unknown => {
    if (typeof x === "string") {
      const m = x.match(/^\$L?([0-9a-f]+)$/);
      if (m && rows.has(m[1])) return rows.get(m[1]);
    }
    return x;
  };
  const out: string[] = [];
  function walk(node: unknown, depth: number): void {
    if (node == null || depth > 600) return;
    if (typeof node === "string") {
      if (node === "$undefined") return;
      const r = deref(node);
      if (r !== node) walk(r, depth + 1);
      else out.push(node);
      return;
    }
    if (typeof node !== "object") return;
    if (Array.isArray(node)) {
      if (node[0] === "$") {
        const tag = node[1];
        const p = (node[3] ?? {}) as { children?: unknown };
        if (typeof tag !== "string") return; // component reference ($Lxx) — not rendered markdown
        if (tag === "br" || tag === "hr") {
          out.push("\n");
          return;
        }
        if (tag === "img") return;
        if (tag === "ul" || tag === "ol") {
          walk(p.children, depth + 1);
          out.push("\n");
          return;
        }
        if (tag === "li") {
          out.push("\n• ");
          walk(p.children, depth + 1);
          return;
        }
        if (BLOCK_TAGS.has(tag)) {
          out.push("\n");
          walk(p.children, depth + 1);
          out.push("\n");
          return;
        }
        walk(p.children, depth + 1);
        return;
      }
      for (const x of node) walk(x, depth + 1);
      return;
    }
    const obj = node as { children?: unknown };
    if (typeof obj.children !== "undefined") walk(obj.children, depth + 1);
  }
  walk(props.children, 0);
  return out
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/\n• \n/g, "\n• ")
    .replace(/^\s+|\s+$/g, "");
}

/** Parse an event page into its structured pieces. Exported for verification scripts. */
export function parseEventDetail(html: string): WtDetail {
  const flight = decodeFlight(html);
  const ld = extractLdEvent(flight);
  let description = "";
  if (flight) {
    const rows = buildRows(flight);
    const prose = findProseProps(rows);
    if (prose) description = proseToText(prose, rows);
  }

  // External registration CTA: {"href":"https://…","event":"click_register",…}
  let applyUrl: string | null = null;
  const cta = flight.match(/\{"href":"((?:https?:)?\/\/[^"]+)","event":"click_register"/);
  if (cta) {
    applyUrl = cta[1].startsWith("//") ? `https:${cta[1]}` : cta[1];
  }

  // Platform-side "报名截止" block: label paragraph followed by "YYYY-MM-DD HH:mm" (Asia/Shanghai).
  const regDeadline = extractDeadlineAfterLabel(flight, "报名截止");
  return { ld, description, applyUrl, regDeadline };
}

function extractDeadlineAfterLabel(flight: string, label: string): string | null {
  const i = flight.indexOf(`"children":"${label}"`);
  if (i < 0) return null;
  const seg = flight.slice(i, i + 280);
  const m = seg.match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
  if (!m) return null;
  return toIso(`${m[1].replace(" ", "T")}:00+08:00`);
}

// ---------------------------------------------------------------------------
// Mapping to HackDex records
// ---------------------------------------------------------------------------

function numOrNull(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** End-of-day epoch (Asia/Shanghai) for an API calendar date such as "2026-12-25". */
function parseLocalDate(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
  const t = Date.parse(`${m ? m[1] : v}T23:59:59+08:00`);
  return Number.isNaN(t) ? null : t;
}

function findPlace(loc: LdEvent["location"]): { name: string | null; city: string | null; street: string | null; lat: number | null; lng: number | null } | null {
  const arr = Array.isArray(loc) ? loc : loc ? [loc] : [];
  for (const l of arr) {
    if (l && typeof l === "object" && l["@type"] === "Place") {
      const addr = l.address && typeof l.address === "object" ? l.address : {};
      return {
        name: l.name ?? null,
        city: addr.addressLocality ?? null,
        street: addr.streetAddress ?? null,
        lat: numOrNull(l.geo?.latitude),
        lng: numOrNull(l.geo?.longitude),
      };
    }
  }
  return null;
}

function mapMode(ldMode: string | undefined, apiMode: string | null | undefined): Mode {
  const m = (ldMode ?? "").toLowerCase();
  if (m.includes("mixed")) return "hybrid";
  if (m.includes("online")) return "online";
  if (m.includes("offline")) return "offline";
  const v = (apiMode ?? "").toLowerCase();
  if (v === "online" || v === "offline" || v === "hybrid") return v;
  return "unknown";
}

const TRACKING_PARAM_RE = /^(utm_[a-z0-9_]*|ccm_[a-z0-9_]*|refer_user_id|share[a-z0-9_]*|spm|ref|from|_source|source_from)$/i;

/** Remove campaign / share tracking params from external apply links. */
export function stripTracking(raw: string): string {
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) {
      if (TRACKING_PARAM_RE.test(k)) u.searchParams.delete(k);
    }
    return u.toString().replace(/\?$/, "");
  } catch {
    return raw;
  }
}

function scaleNumber(num: string, mag: string | undefined): number {
  const n = parseFloat(num.replace(/,/g, ""));
  const mult = mag === "亿" ? 1e8 : mag === "万" ? 1e4 : 1;
  return Math.round(n * mult);
}

/**
 * Rewrite Chinese/English money shorthand into `<number> <CODE>` tokens that
 * `parsePrizeText` understands: "45 万美元" → "450000 USD", "300 万元" → "3000000 CNY".
 */
export function normalizePrizeNumbers(input: string): string {
  let t = input.replace(/\s+/g, " ");
  t = t.replace(/(?:US\$|USD|\$)\s*([\d][\d,]*(?:\.\d+)?)\s*(万|亿)?/gi, (_m, num: string, mag?: string) => `${scaleNumber(num, mag)} USD`);
  t = t.replace(/([\d][\d,]*(?:\.\d+)?)\s*(万|亿)?\s*(美元|美金)/gi, (_m, num: string, mag?: string) => `${scaleNumber(num, mag)} USD`);
  t = t.replace(/([\d][\d,]*(?:\.\d+)?)\s*(万|亿)?\s*(USD)(?![a-z])/gi, (_m, num: string, mag?: string) => `${scaleNumber(num, mag)} USD`);
  t = t.replace(/([\d][\d,]*(?:\.\d+)?)\s*(万|亿)\s*(?:元|块|人民币|RMB|CNY)?/g, (_m, num: string, mag?: string) => `${scaleNumber(num, mag)} CNY`);
  return t;
}

const PRIZE_KEYWORD_RE = /(?:总奖金池|总奖池|奖金池|奖池|总奖金|奖金总额|现金奖池|奖金规模|奖金)/g;
const PRIZE_SEPARATORS = ["\n", "。", "；", ";", "|", "｜", "（", "(", "，", ",", "：", ":", "！", "!", "•"];

/** Pull the first monetary prize phrase out of the event description / title. */
export function extractPrize(
  title: string,
  description: string,
): { raw: string; amount: number | null; currency: string | null; cny: number | null } | null {
  const text = `${title}\n${description}`;
  PRIZE_KEYWORD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PRIZE_KEYWORD_RE.exec(text)) !== null) {
    const lookback = 18;
    const floor = Math.max(0, m.index - lookback);
    let start = floor;
    for (const sep of PRIZE_SEPARATORS) {
      const k = text.lastIndexOf(sep, m.index - 1);
      if (k >= floor && k + 1 > start) start = k + 1;
    }
    const tail = text.slice(m.index, m.index + 48);
    const cut = tail.search(/[。\n；;，,（(｜|]/);
    const end = m.index + (cut === -1 ? tail.length : cut);
    const phrase = cleanText(text.slice(start, end)) ?? "";
    if (!/\d/.test(phrase)) continue;
    // "从 17.5 万美元提升至 45 万美元+" → keep the raised/latest figure, not the old one.
    const raisedAt = Math.max(
      phrase.lastIndexOf("提升至"),
      phrase.lastIndexOf("提升到"),
      phrase.lastIndexOf("增至"),
      phrase.lastIndexOf("增加到"),
      phrase.lastIndexOf("达到"),
      phrase.lastIndexOf("高达"),
    );
    const effective = raisedAt > 0 ? phrase.slice(raisedAt) : phrase;
    const parsed = parsePrizeText(normalizePrizeNumbers(effective), "CNY");
    if (parsed.amount !== null && parsed.amount > 0) {
      return { raw: phrase.slice(0, 140), amount: parsed.amount, currency: parsed.currency, cny: parsed.cny };
    }
  }
  return null;
}

function firstParagraph(text: string, max = 240): string | null {
  const para = text.split(/\n/).find((l) => l.trim().length > 0) ?? "";
  const t = para.trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function mapEvent(it: WtApiEvent, detail: WtDetail | null, now: Date): RecordDraft {
  const ld = detail?.ld ?? null;
  const tags = (it.tags ?? []).filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim());
  const mode = mapMode(ld?.eventAttendanceMode, it.eventMode);
  const place = findPlace(ld?.location);
  const organizer = it.organizerName?.trim() || (typeof ld?.organizer === "object" ? ld?.organizer?.name : ld?.organizer) || null;

  // ---- Dates: JSON-LD holds precise +08:00 timestamps; the API holds local calendar dates ----
  const ldStart = ld?.startDate?.trim() || null;
  const ldEnd = ld?.endDate?.trim() || null;
  let startAt: string | null = null;
  let endAt: string | null = null;
  let startDate: string | null = null;
  let endDate: string | null = null;
  if (ldStart) {
    startDate = ldStart.slice(0, 10);
    startAt = /^\d{4}-\d{2}-\d{2}$/.test(ldStart) ? `${ldStart}T00:00:00.000Z` : toIso(ldStart);
  } else if (it.date) {
    startDate = it.date.slice(0, 10);
    startAt = `${startDate}T00:00:00.000Z`;
  }
  if (ldEnd) {
    endDate = ldEnd.slice(0, 10);
    endAt = /^\d{4}-\d{2}-\d{2}$/.test(ldEnd) ? `${ldEnd}T23:59:59.000Z` : toIso(ldEnd);
  } else if (it.endDate) {
    endDate = it.endDate.slice(0, 10);
    endAt = `${endDate}T23:59:59.000Z`;
  }

  // ---- Description: full markdown intro from the page; fall back to truncated JSON-LD text ----
  const ldDesc = ld?.description ? cleanText(ld.description.replace(/\*\*/g, "")) : null;
  const proseDesc = detail?.description ? cleanText(detail.description.replace(/\*\*/g, "")) : null;
  const description = (proseDesc && proseDesc.length >= 20 ? proseDesc : ldDesc ?? proseDesc)?.slice(0, 5000) ?? null;
  const summary = description ? firstParagraph(description) : null;

  // ---- Geo: source-provided coordinates (JSON-LD Place geo → API lat/lng) beat the offline table ----
  const cityRaw = it.city?.trim() || place?.city || null;
  const venueRaw = place?.name || place?.street || it.venue || null;
  const geoText = [cityRaw, place?.street, it.venue].filter(Boolean).join(", ") || null;
  const geo = resolveLocation(geoText);
  let lat: number | null = null;
  let lng: number | null = null;
  let geoConfidence = 0;
  if (mode !== "online") {
    if (place && place.lat !== null && place.lng !== null) {
      lat = place.lat;
      lng = place.lng;
      geoConfidence = 0.95;
    } else if (numOrNull(it.lat) !== null && numOrNull(it.lng) !== null) {
      lat = numOrNull(it.lat);
      lng = numOrNull(it.lng);
      geoConfidence = 0.95;
    } else if (geo && geo.lat !== null && geo.lng !== null) {
      lat = geo.lat;
      lng = geo.lng;
      geoConfidence = geo.confidence;
    }
  }
  // A Chinese-character city name that misses the offline table still tells us it is in mainland China.
  const cjkCity = cityRaw && /[\u4e00-\u9fff]/.test(cityRaw) ? cityRaw : null;
  const cityZh = geo?.cityZh ?? cjkCity;
  const countryCode = geo?.countryCode ?? (cjkCity ? "CN" : null);
  const country = geo?.country ?? (cjkCity ? "China" : null);
  const continent = geo?.continent ?? (cjkCity ? "asia" : null);
  if (cjkCity && !geo && mode !== "online") geoConfidence = Math.max(geoConfidence, 0.5);

  // ---- Registration link ----
  const canonical = ld?.url || `https://events.waytoagi.com/events/${it.id}`;
  const externalRaw = detail?.applyUrl || it.externalRegUrl || null;
  const applyUrl = externalRaw ? stripTracking(externalRaw) : canonical;

  // ---- Registration deadline (platform field "报名截止") ----
  const regDeadline = detail?.regDeadline ?? null;

  // ---- Prize: first money amount next to 奖金/奖池/总奖金池 in title or intro ----
  const prize = extractPrize(it.title, description ?? "");

  const cover = it.cover ?? (Array.isArray(ld?.image) ? ld?.image[0] : ld?.image) ?? null;
  const isZh = /[\u4e00-\u9fff]/.test(it.title);
  const statusBits = [it.eventKind, it.timeStatus, it.regMode === "station" ? "站内报名" : it.regMode ? "外部报名" : null].filter(Boolean);

  return {
    sourceId: SOURCE.id,
    externalId: it.id,
    sourceUrl: canonical,
    applyUrl,
    title: it.title,
    titleAlt: null,
    summary,
    description,
    organizer,
    organizerUrl: null,
    startAt,
    endAt,
    startDate,
    endDate,
    regDeadline,
    regStartAt: null,
    deadlineKind: regDeadline ? "registration" : "unknown",
    mode,
    cityZh,
    cityEn: geo?.cityEn ?? null,
    region: geo?.region ?? null,
    country,
    countryCode,
    continent,
    venue: mode === "online" ? null : venueRaw,
    lat: mode === "online" ? null : lat,
    lng: mode === "online" ? null : lng,
    geoConfidence: mode === "online" ? 0 : geoConfidence,
    prizeRaw: prize ? prize.raw : null,
    prizeAmount: prize?.amount ?? null,
    prizeCurrency: prize?.currency ?? null,
    prizeCny: prize?.cny ?? null,
    tracks: tags,
    tags: [...tags, "WaytoAGI"],
    participantsCount: null,
    coverImage: cover || null,
    sourceStatusRaw: statusBits.join(" / ") || null,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

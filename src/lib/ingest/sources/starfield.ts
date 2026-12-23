import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { decodeEntities, extractJsonLd, stripTags } from "../html";
import { cleanText, inferTeam } from "../normalize";
import { parsePrizeText } from "../../money";
import type { Mode } from "../../taxonomy";

/**
 * Starfield Labs (formerly lablab.ai) — AI hackathon platform.
 *
 * The public listing page (`/ai-hackathons`) renders one card per event. The card markup is
 * semi-structured HTML with stable `data-slot` attributes: title link, summary, date-range chip,
 * optional "Top prize" label, and a status overlay ("Live" / "Opens …" / "Ended") + Online /
 * In-person pill. We parse those cards directly; the page's JSON-LD ItemList is only used to
 * enumerate slugs if the card layout changes.
 */
export const SOURCE: SourceDef = {
  id: "starfield",
  name: "Starfield Labs",
  kind: "html",
  homepage: "https://starfieldlabs.ai/ai-hackathons",
  fetchIntervalMinutes: 720,
  trustWeight: 0.74,
  robotsPolicy: "robots.txt allows public listing pages; one listing request per run.",
  adapterConfig: {
    listingUrl: "https://starfieldlabs.ai/ai-hackathons",
    note: "lablab.ai redirects here. Cards carry data-slot=title/meta/chip/foot + status pill (Live / Ended / Opens …). Dates are human-readable English ranges without a year on some tokens.",
  },
};

export interface SfCard {
  slug: string;
  title: string;
  summary: string | null;
  dateText: string | null;
  prize: string | null;
  online: boolean | null;
  statusText: string | null;
  coverImage: string | null;
}

/** Parse one event card block (the <article> containing data-slot="title"). */
function parseCard(block: string): SfCard | null {
  const titleLink = block.match(/<h2[^>]*data-slot="title"[^>]*>\s*<a[^>]*href="(\/ai-hackathons\/([a-z0-9-]+))"[^>]*>([\s\S]*?)<\/a>/i);
  if (!titleLink) return null;
  const slug = titleLink[2];
  const title = decodeEntities(stripTags(titleLink[3])).trim();
  if (!title) return null;

  const metaMatch = block.match(/data-slot="meta"[^>]*>([\s\S]*?)<\/p>/i);
  const summary = metaMatch ? decodeEntities(stripTags(metaMatch[1])).trim() || null : null;

  const chipMatch = block.match(/data-slot="chip"[^>]*>([\s\S]*?)<\/span>/i);
  const dateText = chipMatch ? decodeEntities(stripTags(chipMatch[1])).trim() || null : null;

  // "Top prize" label followed by the prize text span
  let prize: string | null = null;
  const prizeMatch = block.match(/Top prize[\s\S]{0,220}?<span class="block truncate">([\s\S]*?)<\/span>/i);
  if (prizeMatch) prize = decodeEntities(stripTags(prizeMatch[1])).trim() || null;

  // Image
  const imgMatch = block.match(/<img[^>]*src="(https:\/\/images\.starfieldlabs\.ai\/[^"]+)"/i);

  // Status text: data-slot="status-line" contains e.g. "Live", "Ended", "Opens in 3 days"; fallback to raw words
  const statusLine = block.match(/data-slot="status-line"[^>]*>([\s\S]*?)<\/span>\s*<\/span>/i);
  let statusText = statusLine ? decodeEntities(stripTags(statusLine[1])).trim() : null;
  if (!statusText) {
    const plain = decodeEntities(stripTags(block));
    const m = plain.match(/\b(Live|Open|Ended|Starting soon|Opens[^|]{0,30}|Judging|Registration open|Upcoming)\b/);
    statusText = m ? m[1].trim() : null;
  }

  // Attendance pill: data-slot="pill" text
  let online: boolean | null = null;
  const pill = block.match(/data-slot="pill"[^>]*>([\s\S]*?)<\/span>/i);
  if (pill) {
    const txt = decodeEntities(stripTags(pill[1])).trim();
    if (/online/i.test(txt)) online = true;
    else if (/in.?person|offline|on.?site|physical/i.test(txt)) online = false;
    else if (/hybrid/i.test(txt)) online = null;
  }

  return { slug, title, summary, dateText, prize, online: online === true ? true : online === false ? false : null, statusText, coverImage: imgMatch ? imgMatch[1] : null };
}

/** Slice the HTML into <article> blocks that belong to event cards. */
function cardBlocks(html: string): string[] {
  const blocks: string[] = [];
  const re = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[0].includes('data-slot="title"') && m[0].includes("/ai-hackathons/")) blocks.push(m[0]);
  }
  return blocks;
}

export function parseListingCards(html: string): SfCard[] {
  const out = new Map<string, SfCard>();
  for (const block of cardBlocks(html)) {
    const c = parseCard(block);
    if (c && !out.has(c.slug)) out.set(c.slug, c);
  }
  if (out.size === 0) {
    // Fallback: JSON-LD ItemList gives titles + urls, but not dates → cards only (often none).
    for (const node of extractJsonLd(html)) {
      const itemList = (node.mainEntity as { itemListElement?: { name?: string; url?: string }[] } | undefined)?.itemListElement;
      if (!Array.isArray(itemList)) continue;
      for (const it of itemList) {
        const slug = it.url?.split("/").filter(Boolean).pop();
        if (slug) out.set(slug, { slug, title: it.name ?? slug, summary: null, dateText: null, prize: null, online: null, statusText: null, coverImage: null });
      }
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Date parsing: "Nov 30, 2026 – Jan 31, 2027" | "Jan 10 – 12, 2027" | "Dec 14 – 22" | "Feb 28 – Mar 2, 2025"
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function monthOf(s: string): number | null {
  return MONTHS[s.slice(0, 3).toLowerCase()] ?? null;
}

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseSfDateRange(text: string | null, now: Date): { start: string; end: string } | null {
  if (!text) return null;
  const t = text.replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim();
  const curYear = now.getUTCFullYear();

  // Full: "Nov 30, 2026 - Jan 31, 2027"
  let m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})\s*-\s*([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})$/);
  if (m) {
    const m1 = monthOf(m[1]), m2 = monthOf(m[4]);
    if (m1 && m2) return { start: ymd(+m[3], m1, +m[2]), end: ymd(+m[6], m2, +m[5]) };
  }
  // Same-month range with year: "Jan 10 - 12, 2027"
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*(\d{1,2}),\s*(\d{4})$/);
  if (m) {
    const mo = monthOf(m[1]);
    if (mo) return { start: ymd(+m[4], mo, +m[2]), end: ymd(+m[4], mo, +m[3]) };
  }
  // Cross-month with year only at the end: "Feb 28 - Mar 2, 2025"
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})$/);
  if (m) {
    const m1 = monthOf(m[1]), m2 = monthOf(m[3]);
    if (m1 && m2) return { start: ymd(+m[5], m1, +m[2]), end: ymd(+m[5], m2, +m[4]) };
  }
  // No year: "Dec 14 - 22" (assume current year, roll over if the month is already past by > 6 months)
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*(\d{1,2})$/);
  if (m) {
    const mo = monthOf(m[1]);
    if (mo) {
      let y = curYear;
      const cand = Date.UTC(y, mo - 1, +m[2]);
      if (cand < now.getTime() - 180 * 86_400_000) y += 1;
      return { start: ymd(y, mo, +m[2]), end: ymd(y, mo, +m[3]) };
    }
  }
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*([A-Za-z]{3,9})\s+(\d{1,2})$/);
  if (m) {
    const m1 = monthOf(m[1]), m2 = monthOf(m[3]);
    if (m1 && m2) {
      let y = curYear;
      const cand = Date.UTC(y, m1 - 1, +m[2]);
      if (cand < now.getTime() - 180 * 86_400_000) y += 1;
      return { start: ymd(y, m1, +m[2]), end: ymd(y, m2, +m[4]) };
    }
  }
  // single day: "Jan 24, 2027" / "Jan 24"
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:,\s*(\d{4}))?$/);
  if (m) {
    const mo = monthOf(m[1]);
    if (mo) {
      let y = m[3] ? +m[3] : curYear;
      if (!m[3] && Date.UTC(y, mo - 1, +m[2]) < now.getTime() - 180 * 86_400_000) y += 1;
      return { start: ymd(y, mo, +m[2]), end: ymd(y, mo, +m[2]) };
    }
  }
  return null;
}

export async function fetchStarfield(ctx: SourceContext): Promise<RecordDraft[]> {
  const res = await fetchText(SOURCE.id, SOURCE.adapterConfig.listingUrl as string, { accept: "text/html" });
  const cards = parseListingCards(res.text);
  if (cards.length === 0) throw new Error("starfield: no event cards found on listing page (layout changed?)");
  const nowMs = ctx.now.getTime();
  const drafts: RecordDraft[] = [];
  for (const c of cards) {
    if (/^ended$/i.test(c.statusText ?? "")) continue;
    const range = parseSfDateRange(c.dateText, ctx.now);
    if (range && Date.parse(`${range.end}T23:59:59Z`) < nowMs - 2 * 86_400_000) continue;
    drafts.push(mapCard(c, range, ctx.now));
  }
  ctx.log(`starfield: ${cards.length} cards, ${drafts.length} running/upcoming`);
  return drafts;
}

function mapCard(c: SfCard, range: { start: string; end: string } | null, now: Date): RecordDraft {
  const mode: Mode = c.online === true ? "online" : c.online === false ? "offline" : "unknown";
  // Starfield Labs is an online-first platform; when no pill was found assume online.
  const finalMode: Mode = mode === "unknown" && !c.online ? "online" : mode;
  // "Top prize: PS5 Pro + GTA VI" is a physical prize, not cash: only parse when the text carries a currency/amount.
  const prizeTextRaw = c.prize && /[\$¥€£₹]|\d\s*(k|K|万|美元|元)|USD|EUR|CNY/i.test(c.prize) ? `Top prize: ${c.prize}` : null;
  const prize = parsePrizeText(prizeTextRaw, "USD");
  const desc = c.summary ? cleanText(c.summary) : null;
  const team = inferTeam(desc ?? "");
  const isZh = /[\u4e00-\u9fff]/.test(c.title);
  return {
    sourceId: SOURCE.id,
    externalId: c.slug,
    sourceUrl: `https://starfieldlabs.ai/ai-hackathons/${c.slug}`,
    applyUrl: `https://starfieldlabs.ai/ai-hackathons/${c.slug}`,
    title: c.title,
    summary: c.summary,
    description: desc,
    organizer: "Starfield Labs",
    organizerUrl: "https://starfieldlabs.ai",
    startAt: range ? `${range.start}T00:00:00Z` : null,
    endAt: range ? `${range.end}T23:59:59Z` : null,
    startDate: range?.start ?? null,
    endDate: range?.end ?? null,
    regDeadline: range ? `${range.start}T00:00:00Z` : null, // registration typically closes when the hackathon starts
    deadlineKind: "registration",
    mode: finalMode,
    venue: null,
    cityZh: null,
    cityEn: null,
    region: null,
    country: null,
    countryCode: null,
    continent: null,
    lat: null,
    lng: null,
    geoConfidence: 0,
    prizeRaw: c.prize ? `Top prize: ${c.prize}` : null,
    prizeAmount: prize.amount,
    prizeCurrency: prize.currency,
    prizeCny: prize.cny,
    teamMin: team.min,
    teamMax: team.max,
    teamRaw: team.raw,
    tracks: ["AI"],
    tags: ["AI", "Starfield Labs"],
    coverImage: c.coverImage,
    sourceStatusRaw: c.statusText,
    locale: isZh ? "zh" : "en",
    verifiedAt: now.toISOString(),
  };
}

/** Keep helpers referenced for future detail-page enrichment. */
export const _internal = { toIso, toDateOnly, resolveLocation };

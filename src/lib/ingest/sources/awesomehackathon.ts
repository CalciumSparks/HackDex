import type { SourceDef } from "../../types";
import type { RecordDraft, SourceContext } from "./types";
import { fetchText, politeDelay } from "../fetcher";
import { resolveLocation } from "../../geo";
import { toIso, toDateOnly } from "../../dates";
import { parsePrizeText } from "../../money";
import type { Mode } from "../../taxonomy";

/**
 * GitHub awesome-hackathon style lists — semi-structured Markdown sources maintained by
 * the community. Rather than crawling arbitrary repos, we read a curated set of list
 * repositories whose READMEs are auto-updated event tables / structured listings:
 *
 *   - Hack-HQ/hackhq                 → `.github/scripts/listings.json` (structured JSON, refreshed daily)
 *   - Hackathon-Radar/hackathons     → README Markdown table (live & starting-soon; 470 rows)
 *   - lorenzopalaia/HackTrack-EU     → README Markdown table (Europe)
 *   - lunasyntax21/awesome-egypt-tech-events → README Markdown tables (Egypt)
 *
 * Only rows that carry a concrete date are kept; table rows are parsed into the same
 * record shape as the API adapters. Raw.githubusercontent.com is fetched with one request
 * per file (HEAD on `main`; README fallback), no API key required.
 */
export const SOURCE: SourceDef = {
  id: "awesomehackathon",
  name: "GitHub Awesome Lists",
  kind: "dataset",
  homepage: "https://github.com/topics/awesome-hackathon",
  fetchIntervalMinutes: 720,
  trustWeight: 0.62,
  robotsPolicy: "Public raw.githubusercontent.com README / listings.json files of community-maintained awesome-hackathon lists (one request per list per run).",
  adapterConfig: {
    lists: [
      { repo: "Hack-HQ/hackhq", branch: "main", kind: "hackhq-json", path: ".github/scripts/listings.json", label: "HackHQ" },
      { repo: "Hackathon-Radar/hackathons", branch: "main", kind: "radar-md", path: "README.md", label: "Hackathon Radar list" },
      { repo: "lorenzopalaia/HackTrack-EU", branch: "main", kind: "track-md", path: "README.md", label: "HackTrack EU" },
      { repo: "lunasyntax21/awesome-egypt-tech-events", branch: "main", kind: "egypt-md", path: "README.md", label: "Awesome Egypt Tech Events" },
    ],
    note: "The lists are aggregators themselves (upstream sources: Devpost/MLH/Devfolio/Luma/organizer sites) → trust weight kept modest; original sources win the merge.",
  },
};

const RAW = "https://raw.githubusercontent.com";

interface ListCfg { repo: string; branch: string; kind: string; path: string; label: string }

export async function fetchAwesomeHackathon(ctx: SourceContext): Promise<RecordDraft[]> {
  const out: RecordDraft[] = [];
  const lists = SOURCE.adapterConfig.lists as ListCfg[];
  for (const cfg of lists) {
    let text: string;
    try {
      const url = `${RAW}/${cfg.repo}/${cfg.branch}/${cfg.path}`;
      const res = await fetchText(SOURCE.id, url, { accept: "text/plain, text/markdown, application/json" });
      text = res.text;
    } catch (e) {
      ctx.log(`${cfg.repo} ${cfg.path} failed: ${(e as Error).message}`);
      continue;
    }
    let drafts: RecordDraft[] = [];
    const now = ctx.now;
    try {
      if (cfg.kind === "hackhq-json") drafts = parseHackHqJson(text, now);
      else if (cfg.kind === "radar-md") drafts = parseMarkdownTableLists(text, now, cfg);
      else if (cfg.kind === "track-md") drafts = parseMarkdownTableLists(text, now, cfg);
      else if (cfg.kind === "egypt-md") drafts = parseMarkdownTableLists(text, now, cfg);
    } catch (e) {
      ctx.log(`${cfg.repo} parse failed: ${(e as Error).message}`);
    }
    ctx.log(`${cfg.label} (${cfg.repo}): ${drafts.length} records`);
    out.push(...drafts);
    await politeDelay(250);
  }
  return out;
}

// ---------------------------------------------------------------------------
// HackHQ listings.json — auto-updated JSON with structured fields
// ---------------------------------------------------------------------------
function parseHackHqJson(text: string, now: Date): RecordDraft[] {
  const arr = JSON.parse(text) as {
    id: string; company_name?: string; title?: string; url?: string; locations?: string[]; format?: string;
    prize?: string; state?: string; active?: boolean; is_visible?: boolean; startDate?: string; endDate?: string; deadline?: string;
  }[];
  if (!Array.isArray(arr)) return [];
  const nowMs = now.getTime();
  const out: RecordDraft[] = [];
  for (const e of arr) {
    if (!e.active || e.is_visible === false) continue;
    if (!e.title || !e.url) continue;
    const start = toIso(e.startDate) ? toDateOnly(`${e.startDate}`) : null;
    const end = e.endDate ? `${e.endDate}`.slice(0, 10) : start;
    const endT = end ? Date.parse(`${end}T23:59:59Z`) : NaN;
    if (Number.isFinite(endT) && endT < nowMs - 2 * 86_400_000) continue;
    // Non-event listings that slip into community lists: courses, placements, job postings.
    if (NON_EVENT_RE.test(e.title)) continue;
    // "Open forever" placeholder windows (e.g. 2018 → 2030, 10-year events) are not real events.
    if (start && end && Date.parse(end) - Date.parse(start) > 400 * 86_400_000) continue;
    const deadline = e.deadline ? `${e.deadline}`.slice(0, 10) : null;
    const fmt = (e.format ?? "").toLowerCase();
    const mode: Mode = fmt.includes("hybrid") ? "hybrid" : fmt.includes("virtual") || fmt.includes("online") ? "online" : fmt.includes("person") || fmt.includes("offline") ? "offline" : "unknown";
    const locParts = (e.locations ?? []).filter((l) => l && !/^(tba|online|anywhere|virtual)$/i.test(l));
    const locText = locParts.join(", ");
    const geo = mode === "online" ? null : resolveLocation(locText);
    const prizeRaw = e.prize && !/^tba$/i.test(e.prize) && !/amount tba/i.test(e.prize) ? e.prize : e.prize === "TBA" ? null : e.prize ?? null;
    const prize = parsePrizeText(prizeRaw, "USD");
    // Clean the title: strip trailing "— Apr 3–4, 2027" decorations common in HackHQ titles.
    const cleanTitle = e.title.replace(/\s+[—–-]\s+[A-Z][a-z]{2}\s+\d{1,2}(?:[–-]\d{1,2})?,?\s*20\d\d\s*$/, "").trim();
    const isZh = /[\u4e00-\u9fff]/.test(cleanTitle);
    out.push({
      sourceId: SOURCE.id,
      externalId: `hackhq:${e.id}`,
      sourceUrl: "https://github.com/Hack-HQ/hackhq",
      applyUrl: e.url,
      title: cleanTitle,
      summary: [e.company_name, locParts[0] ?? (e.locations ?? []).join(", ")].filter(Boolean).join(" · ") || null,
      description: null,
      organizer: e.company_name ?? null,
      organizerUrl: null,
      startAt: start ? `${start}T00:00:00Z` : null,
      endAt: end ? `${end}T23:59:59Z` : null,
      startDate: start,
      endDate: end,
      regDeadline: deadline ? `${deadline}T23:59:59Z` : null,
      deadlineKind: deadline ? "registration" : "unknown",
      mode,
      cityZh: geo?.cityZh ?? null,
      cityEn: geo?.cityEn ?? null,
      region: geo?.region ?? null,
      country: geo?.country ?? null,
      countryCode: geo?.countryCode ?? null,
      continent: geo?.continent ?? null,
      venue: null,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
      geoConfidence: geo?.confidence ?? 0,
      prizeRaw,
      prizeAmount: prize.amount,
      prizeCurrency: prize.currency,
      prizeCny: prize.cny,
      tracks: [],
      tags: ["HackHQ", e.state === "opens_soon" ? "即将开放" : "报名中"],
      coverImage: null,
      sourceStatusRaw: e.state ?? null,
      locale: isZh ? "zh" : "en",
      verifiedAt: now.toISOString(),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// README Markdown tables (Hackathon Radar / HackTrack-EU / Egypt events)
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function parseMonthName(s: string): number | null {
  const k = s.toLowerCase().slice(0, 3);
  return MONTHS[k] ?? null;
}

/** Parse English date range strings used by the README tables: "Jan 10, 2027 – Feb 1, 2027", "9 Jan 2027", "11 Dec-13, 2026". */
const NON_EVENT_RE = /(\bcourse\b|training\b|placement readiness|specialist\b|\bhiring\b|\bjob\b|internship|recruitment|scholarship|webinar|lecture)/i;

export function parseEnglishDateRange(text: string, fallbackYear: number): { start: string; end: string } | null {
  const t = text.replace(/\u00a0/g, " ").replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim();
  const pad = (n: number) => String(n).padStart(2, "0");
  const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
  // "Jan 10, 2027 - Feb 1, 2027" / "Jul 18, 2018 – Jan 1, 2030"
  let m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\s*-\s*([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const m1 = parseMonthName(m[1]), m2 = parseMonthName(m[4]);
    if (m1 && m2) return { start: ymd(+m[3], m1, +m[2]), end: ymd(+m[6], m2, +m[5]) };
  }
  // "11 Dec-13, 2026" (HackTrack-EU)
  m = t.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s*-\s*(\d{1,2}),?\s*(\d{4})$/);
  if (m) {
    const mo = parseMonthName(m[2]);
    if (mo) return { start: ymd(+m[4], mo, +m[1]), end: ymd(+m[4], mo, +m[3]) };
  }
  // "9 Jan 2027" (HackTrack-EU)
  m = t.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (m) {
    const mo = parseMonthName(m[2]);
    if (mo) return { start: ymd(+m[3], mo, +m[1]), end: ymd(+m[3], mo, +m[1]) };
  }
  // "Jan 10 - 12, 2027" / "Jan 10, 2027"
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2})\s*-\s*(\d{1,2}),?\s*(\d{4})$/);
  if (m) {
    const mo = parseMonthName(m[1]);
    if (mo) return { start: ymd(+m[4], mo, +m[2]), end: ymd(+m[4], mo, +m[3]) };
  }
  m = t.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const mo = parseMonthName(m[1]);
    if (mo) return { start: ymd(+m[3], mo, +m[2]), end: ymd(+m[3], mo, +m[2]) };
  }
  // "Dec 22, 2026 – Jan 5, 2027" handled above; single "Jan 2027" month only → null (too vague)
  void fallbackYear;
  return null;
}

interface MdRow { cells: string[] }

function tableRows(text: string): { header: string[]; rows: MdRow[] }[] {
  const out: { header: string[]; rows: MdRow[] }[] = [];
  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    if (/^\s*\|.*\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const split = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
      const header = split(lines[i]);
      const rows: MdRow[] = [];
      let j = i + 2;
      while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) {
        rows.push({ cells: split(lines[j]) });
        j++;
      }
      out.push({ header, rows });
      i = j;
    } else i++;
  }
  return out;
}

function stripMd(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`~]/g, "").replace(/🎓|🔥|✅|🌐|📍|🟢|🔴/g, "").replace(/\s+/g, " ").trim();
}

function mdLink(s: string): string | null {
  const m = s.match(/\]\((https?:\/\/[^)\s]+)\)/);
  if (m) return m[1];
  const a = s.match(/href="(https?:\/\/[^"]+)"/);
  return a ? a[1] : null;
}

function parseMarkdownTableLists(text: string, now: Date, cfg: ListCfg): RecordDraft[] {
  const nowMs = now.getTime();
  const tables = tableRows(text);
  const out: RecordDraft[] = [];
  let seq = 0;
  for (const tbl of tables) {
    const H = tbl.header.map((h) => h.toLowerCase());
    const col = (...names: string[]) => H.findIndex((h) => names.some((n) => h.includes(n)));
    const iName = col("hackathon", "event", "name");
    const iWhen = col("when", "date");
    const iWhere = col("where", "location");
    const iLink = col("link", "url");
    const iPrize = col("prize");
    const iFormat = col("format");
    const iOrganizer = col("organizer", "host");
    if (iName < 0 || iWhen < 0) continue;
    for (const row of tbl.rows) {
      seq++;
      const name = stripMd(row.cells[iName] ?? "");
      const whenRaw = stripMd(row.cells[iWhen] ?? "");
      const whereText = iWhere >= 0 ? stripMd(row.cells[iWhere] ?? "") : "";
      const urlCell = iLink >= 0 ? row.cells[iLink] ?? "" : "";
      const applyUrl = mdLink(urlCell) ?? mdLink(row.cells[iName] ?? "");
      const prizeRaw = iPrize >= 0 ? stripMd(row.cells[iPrize] ?? "") : "";
      const organizer = iOrganizer >= 0 ? stripMd(row.cells[iOrganizer] ?? "") : "";
      const fmtRaw = iFormat >= 0 ? stripMd(row.cells[iFormat] ?? "") : whereText;
      if (!name || name.length < 3) continue;
      if (!/[A-Za-z\u4e00-\u9fff]{3,}/.test(name)) continue;
      // Dates: only rows with an explicit date (or a month-year) survive.
      const range = parseEnglishDateRange(whenRaw, now.getUTCFullYear());
      if (!range) continue;
      const endT = Date.parse(`${range.end}T23:59:59Z`);
      if (Number.isFinite(endT) && endT < nowMs - 3 * 86_400_000) continue;
      if (NON_EVENT_RE.test(name)) continue;
      // Kaggle-style perpetual competitions / placeholder windows ("… – Jan 1, 2030", multi-year spans) are not hackathons.
      if (/^20(29|30|31)-/.test(range.end)) continue;
      if (Date.parse(range.end) - Date.parse(range.start) > 400 * 86_400_000) continue;
      const mode: Mode = /hybrid/i.test(fmtRaw) ? "hybrid" : /online|virtual/i.test(fmtRaw) ? "online" : /person|offline/i.test(fmtRaw) ? "offline" : "unknown";
      const geo = mode === "online" ? null : resolveLocation(whereText);
      const prize = parsePrizeText(prizeRaw && !/^[—-]$/.test(prizeRaw) ? prizeRaw : null, "USD");
      const isZh = /[\u4e00-\u9fff]/.test(name);
      const sourceUrl = `https://github.com/${cfg.repo}`;
      out.push({
        sourceId: SOURCE.id,
        externalId: `${cfg.kind}:${range.start}:${name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-").slice(0, 40)}:${seq}`,
        sourceUrl,
        applyUrl: applyUrl ?? sourceUrl,
        title: name,
        summary: [whereText, /online/i.test(fmtRaw) ? "线上" : null, organizer].filter(Boolean).join(" · ") || null,
        description: null,
        organizer: organizer || (cfg.kind === "radar-md" ? "Hackathon Radar list" : cfg.label),
        organizerUrl: null,
        startAt: `${range.start}T00:00:00Z`,
        endAt: `${range.end}T23:59:59Z`,
        startDate: range.start,
        endDate: range.end,
        regDeadline: null,
        deadlineKind: "unknown",
        mode,
        cityZh: geo?.cityZh ?? null,
        cityEn: geo?.cityEn ?? null,
        region: geo?.region ?? null,
        country: geo?.country ?? null,
        countryCode: geo?.countryCode ?? null,
        continent: geo?.continent ?? null,
        venue: null,
        lat: geo?.lat ?? null,
        lng: geo?.lng ?? null,
        geoConfidence: geo?.confidence ?? 0,
        prizeRaw: prizeRaw && !/^[—-]$/.test(prizeRaw) ? prizeRaw : null,
        prizeAmount: prize.amount,
        prizeCurrency: prize.currency,
        prizeCny: prize.cny,
        tracks: [],
        tags: ["Awesome List", cfg.label],
        coverImage: null,
        sourceStatusRaw: null,
        locale: isZh ? "zh" : "en",
        verifiedAt: now.toISOString(),
      });
    }
  }
  return out;
}

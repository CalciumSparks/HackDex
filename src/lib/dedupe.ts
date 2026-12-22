import type { EventRow, EventView } from "./types";
import { computeStatus } from "./status";
import { jsonParse } from "./db";

// ---------------------------------------------------------------------------
// Text normalisation for blocking + similarity
// ---------------------------------------------------------------------------

/** Words that describe the *kind* of event rather than its identity. */
const STOP = new Set([
  "the", "a", "an", "and", "or", "of", "for", "with", "by", "to", "in", "on", "at", "from", "vs",
  "hackathon", "hackathons", "hack", "hacks", "ideathon", "challenge", "challenges", "competition",
  "contest", "event", "events", "jam", "global", "national", "international", "online", "virtual",
  "edition", "season", "annual", "official", "presented", "powered", "buildathon", "weekend",
  "summer", "winter", "spring", "fall", "autumn",
]);

/** Generic words that appear in tons of unrelated titles; alone they never identify an event. */
const GENERIC = new Set([
  "ai", "ml", "code", "coding", "coder", "build", "builder", "builders", "building", "tech", "technology",
  "technologies", "dev", "developer", "developers", "digital", "future", "innovation", "innovative",
  "smart", "open", "data", "design", "designer", "designers", "game", "gaming", "web", "web3", "app", "apps",
  "cloud", "crypto", "startup", "startups", "lab", "labs", "studio", "world", "next", "new", "first",
  "youth", "campus", "college", "university", "student", "students", "summit", "forum", "conference",
  "fest", "festival", "sprint", "series", "techfest", "gen", "genai", "agent", "agents", "agentic",
  "prototype", "idea", "ideas", "project", "projects", "product", "products", "solution", "solutions",
  "system", "systems", "platform", "platforms", "software", "tool", "tools", "team", "teams", "club",
  "programming", "competitive", "exam", "training", "test", "workshop", "bootcamp", "hour", "hours", "hrs",
  "hackers", "hacker", "community", "challengefest", "level", "national", "regional", "local", "edition",
]);

/** Month / season / ordinal words that mark an *edition*, not a different event. */
const EDITION_WORDS = new Set([
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
  "november", "december", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "spring", "summer", "fall", "autumn", "winter", "annual", "edition", "season", "vol", "volume",
  "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii",
]);

const CJK_RUN = /[\u3400-\u9fff]+/g;
const SUBTITLE_SPLIT = /\s*(?::|：|\s[-–—|｜]\s|–|—|\||｜)\s*/;

/** Generic Chinese phrases stripped before making bigrams (the CJK equivalent of STOP/GENERIC). */
const CJK_GENERIC = [
  "黑客松", "黑客马拉松", "创客松", "马拉松", "线上", "线下", "挑战赛", "挑战", "大赛", "比赛", "竞赛",
  "全国", "全球", "国际", "中国", "高校", "大学生", "学生", "校园", "青年", "创新", "创业", "科技",
  "人工智能", "智能", "开发者", "编程", "创作", "活动", "赛事", "赛季", "首届", "第二届", "第三届",
  "年度", "计划", "公益", "开源", "城市", "站",
];

function stripCjkGeneric(run: string): string {
  let s = run;
  for (const g of CJK_GENERIC) s = s.split(g).join(" ");
  return s;
}

export interface TitleTokens {
  /** distinctive ASCII tokens from the full title */
  words: string[];
  /** ASCII words that carry no identity on their own ("ai", "code", "build"...) */
  generic: string[];
  /** CJK bigrams from the full title */
  bigrams: string[];
  /** compact ASCII signature of the *base* title (subtitle, edition words/numbers removed) */
  base: string;
  /** normalized lowercase full title */
  normalized: string;
  /** year / edition markers ("2027", "9", "xiii") */
  editions: string[];
}

export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKC")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    // "SKYVEX'27" / "HackNovax’27" → edition token "27" (separated so it is recognised as an edition marker)
    .replace(/[’'`](\d{2})\b/g, " $1")
    .replace(/[’'`]/g, "")
    .replace(/[“”"«»()（）\[\]【】「」『』]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ROMAN_ED = /^(ii|iii|iv|vi|vii|viii|ix|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)$/;

function baseSegment(normalized: string): string {
  const parts = normalized.split(SUBTITLE_SPLIT).map((s) => s.trim()).filter(Boolean);
  // Pick the first segment that carries an identity token.
  for (const p of parts) {
    if (/[a-z]{3,}|[\u3400-\u9fff]{2,}/.test(p)) return p;
  }
  return parts[0] ?? normalized;
}

export function titleTokens(title: string): TitleTokens {
  const normalized = normalizeTitle(title);
  const editions: string[] = [];

  const rawWords = normalized.match(/[a-z0-9]+/g) ?? [];
  const words: string[] = [];
  const generic: string[] = [];
  for (const w of rawWords) {
    if (/^(19|20)\d{2}$/.test(w)) {
      editions.push(w);
      continue;
    }
    if (ROMAN_ED.test(w)) {
      editions.push(w);
      continue;
    }
    if (/^v\d{1,2}$/.test(w)) {
      editions.push(w.slice(1));
      continue;
    }
    if (/^\d+(\.\d+)?$/.test(w) && w.length <= 4) {
      editions.push(w.replace(/\.0$/, ""));
      continue;
    }
    if (EDITION_WORDS.has(w)) continue;
    if (STOP.has(w)) continue;
    if (/^\d+$/.test(w)) continue; // bare numbers ("24" in "24-hour", "305") are not identity words
    if (w.length < 2) continue;
    if (GENERIC.has(w)) {
      generic.push(w);
      continue;
    }
    words.push(stripPlural(w));
  }

  // Base tokens: words of the base (first subtitle) segment, edition markers removed.
  const baseSeg = baseSegment(normalized);
  const baseWords: string[] = [];
  for (const w of baseSeg.match(/[a-z0-9]+/g) ?? []) {
    if (/^(19|20)\d{2}$/.test(w) || ROMAN_ED.test(w) || /^\d+(\.\d+)?$/.test(w)) {
      if (!editions.includes(w) && !/^\d+(\.\d+)?$/.test(w)) editions.push(w);
      continue;
    }
    if (EDITION_WORDS.has(w) || STOP.has(w)) continue;
    if (w.length < 2) continue;
    baseWords.push(stripPlural(w));
  }
  const base = [...new Set(baseWords)].join("");
  // CJK: build bigrams from the title after removing generic phrases (黑客松/线上/挑战赛...).
  // Use the longest remaining run so a subtitle like "· 上海站" doesn't dominate.
  const cjkStrippedRuns = (normalized.match(CJK_RUN) ?? [])
    .map(stripCjkGeneric)
    .flatMap((x) => x.match(CJK_RUN) ?? [])
    .filter((r) => r.length >= 2);
  const cjkRun = cjkStrippedRuns.sort((x, y) => y.length - x.length)[0] ?? "";
  const bigrams: string[] = [];
  for (let i = 0; i < cjkRun.length - 1; i++) bigrams.push(cjkRun.slice(i, i + 2));
  // A single CJK bigram (e.g. "钠电") is kept as one token so cjk similarity still has something to work with.
  if (bigrams.length === 0 && cjkRun.length === 1) bigrams.push(cjkRun);

  return { words: [...new Set(words)], generic: [...new Set(generic)], bigrams: [...new Set(bigrams)], base, normalized, editions: [...new Set(editions)] };
}

function sharedCount(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let n = 0;
  for (const x of a) if (setB.has(x)) n++;
  return n;
}

function stripPlural(w: string): string {
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) return w.slice(0, -1);
  return w;
}

// ---------------------------------------------------------------------------
// Similarity scoring
// ---------------------------------------------------------------------------

function overlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let inter = 0;
  for (const x of a) if (setB.has(x)) inter++;
  return inter / Math.min(a.length, b.length);
}

function dice(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let inter = 0;
  for (const x of a) if (setB.has(x)) inter++;
  return (2 * inter) / (a.length + b.length);
}

/** Character bigram Dice similarity for compact ASCII strings. */
export function bigramDice(a: string, b: string): number {
  const x = a.replace(/[^a-z0-9]/g, "");
  const y = b.replace(/[^a-z0-9]/g, "");
  if (x.length < 2 || y.length < 2) return x === y && x.length > 0 ? 0.9 : 0;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ga = grams(x);
  const gb = grams(y);
  let inter = 0;
  for (const [g, n] of ga) inter += Math.min(n, gb.get(g) ?? 0);
  return (2 * inter) / (x.length - 1 + (y.length - 1));
}

export interface DedupeCandidate {
  id: number;
  title: string;
  organizer: string | null;
  start_date: string | null;
  end_date: string | null;
  city_en: string | null;
  country_code: string | null;
  official_url: string | null;
  apply_url: string | null;
  mode?: string | null;
  /** Source ids that currently contribute a record to this event. */
  sources?: string[];
}

interface Prepared {
  c: DedupeCandidate;
  t: TitleTokens;
  host: string | null;
  org: string;
}

/** Platform hosts are shared by many distinct events → not an identity signal. */
const PLATFORM_HOSTS = new Set([
  "devpost.com", "devfolio.co", "unstop.com", "dorahacks.io", "mlh.com", "mlh.io",
  "hackertrip.space", "hackertrip.cn", "hackathonweekly.com", "eventbrite.com", "lu.ma", "luma.com",
  "meetup.com", "hackathon.com", "lablab.ai", "kaggle.com", "hackerearth.com", "challenge.gov",
]);

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    if (PLATFORM_HOSTS.has(h)) return null;
    return h;
  } catch {
    return null;
  }
}

function normOrg(org: string | null): string {
  if (!org) return "";
  return org
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "")
    .trim();
}

export function prepare(c: DedupeCandidate): Prepared {
  return { c, t: titleTokens(c.title), host: hostOf(c.official_url) ?? hostOf(c.apply_url), org: normOrg(c.organizer) };
}

export interface PairScore {
  total: number;
  titleScore: number;
  sameHost: boolean;
  sameOrg: boolean;
  dateCompatible: boolean;
  /** Days between the earlier event's end and the later event's start (0 when overlapping). */
  dateGapDays: number | null;
  countryMismatch: boolean;
  reasons: string[];
}

const DAY = 86_400_000;

/** Dates are "compatible" when they overlap, or one side has no dates at all. */
function datesCompatible(a: DedupeCandidate, b: DedupeCandidate): { ok: boolean; overlapDays: number } {
  if (!a.start_date || !b.start_date) return { ok: true, overlapDays: 0 };
  const as = Date.parse(a.start_date), ae = Date.parse(a.end_date ?? a.start_date);
  const bs = Date.parse(b.start_date), be = Date.parse(b.end_date ?? b.start_date);
  const latestStart = Math.max(as, bs);
  const earliestEnd = Math.min(ae, be);
  if (latestStart <= earliestEnd) return { ok: true, overlapDays: (earliestEnd - latestStart) / DAY };
  const gapDays = (latestStart - earliestEnd) / DAY;
  return { ok: gapDays <= 1, overlapDays: -gapDays };
}

/** Title similarity in [0, 1] with guards against short-name false positives. */
export function titleSimilarity(a: TitleTokens, b: TitleTokens): { score: number; reason: string | null } {
  let score = 0;
  let reason: string | null = null;

  // 1) Base-title exact match: "Hoya Hacks 2027" vs "Hoya Hacks", "DragonHacks 2027: Fire and Ice" vs "DragonHacks".
  //    Guard for mixed CJK titles: the ASCII "base" is only the acronym part, so two unrelated
  //    Chinese titles that share an acronym ("…AIGC赏金猎人…" vs "…科学AIGC影像…") collapse to the
  //    same base. When either title carries CJK, require the CJK bigrams to actually agree.
  const cjkOk = (x: TitleTokens, y: TitleTokens): boolean => {
    const xHasCjk = /[\u3400-\u9fff]/.test(x.normalized);
    const yHasCjk = /[\u3400-\u9fff]/.test(y.normalized);
    if (!xHasCjk && !yHasCjk) return true;
    if (x.bigrams.length === 0 || y.bigrams.length === 0) return false;
    if (x.bigrams[0] !== y.bigrams[0]) return false;
    return dice(x.bigrams, y.bigrams) >= 0.5;
  };
  if (a.base.length >= 3 && a.base === b.base && cjkOk(a, b)) {
    score = 1;
    reason = "base-title-equal";
  } else if (a.base.length >= 5 && b.base.length >= 5 && cjkOk(a, b)) {
    const [shorter, longer] = a.base.length <= b.base.length ? [a.base, b.base] : [b.base, a.base];
    const remainder = longer.slice(shorter.length);
    // Containment only counts when one side is the other plus a tiny typo/edition suffix
    // ("hackbi" vs "hackbix"). A shared brand prefix alone ("checkpoint" ⊂ "checkpointlineage") is not enough.
    if (longer.startsWith(shorter) && remainder.length <= 2) {
      score = 0.82 + 0.1 * (shorter.length / longer.length);
      reason = "base-title-contains";
    }
  }

  // 2) Full-title word Dice over *distinctive* words only. A single shared distinctive word
  //    ("build" / "code" style overlap excluded) is weak evidence and gets discounted.
  const shared = sharedCount(a.words, b.words);
  let wordScore = dice(a.words, b.words);
  if (shared === 0) wordScore = 0;
  else if (shared === 1) {
    // A single shared distinctive word: strong only when it IS the whole name on both sides
    // ("Joystix" ⊂ "Joystix Winter 2026") and not a common short word like "good".
    const shorter = Math.min(a.words.length, b.words.length);
    wordScore = Math.min(wordScore, shorter === 1 ? 0.52 : wordScore * 0.6);
  }
  if (wordScore > score) {
    score = wordScore;
    if (wordScore >= 0.6) reason = `word-dice:${wordScore.toFixed(2)}`;
  }
  // Titles made only of generic words ("AI Agent Hackathon" vs "AI Agents 2027"):
  // compare generic words too, but never above the "needs corroboration" range on its own.
  if (score < 0.5 && a.words.length === 0 && b.words.length === 0) {
    const gShared = sharedCount(a.generic, b.generic);
    const gDice = dice(a.generic, b.generic);
    if (gShared >= 2 && gDice >= 0.6) {
      score = Math.min(0.6, gDice * 0.9);
      reason = `generic-dice:${gDice.toFixed(2)}`;
    }
  }

  // 3) Compact bigram similarity, heavily discounted when the names don't share a prefix
  //    ("lyfehacks" vs "femmehacks" only share the generic "hacks" tail).
  if (a.base.length >= 5 && b.base.length >= 5 && a.base !== b.base) {
    let bg = bigramDice(a.base, b.base);
    // Sharing a prefix is weak evidence ("hackthecure" vs "hackthefuture"); only near-identical
    // bases (handled above) earn a high score.
    if (a.base.slice(0, 3) !== b.base.slice(0, 3)) bg *= 0.4;
    else bg *= 0.55;
    if (bg > score) {
      score = bg;
      if (bg >= 0.6) reason = `bigram:${bg.toFixed(2)}`;
    }
  }

  // 4) CJK bigrams (generic phrases already stripped).
  if (a.bigrams.length >= 2 && b.bigrams.length >= 2) {
    const cjk = dice(a.bigrams, b.bigrams);
    // Require a shared leading bigram (the distinctive head of the name) to count fully.
    const sharedHead = a.bigrams[0] === b.bigrams[0];
    const adj = sharedHead ? cjk : cjk * 0.5;
    if (adj > score) {
      score = adj;
      if (adj >= 0.6) reason = `cjk-bigrams:${adj.toFixed(2)}`;
    }
  } else if (a.bigrams.length === 1 && b.bigrams.length === 1 && a.bigrams[0] === b.bigrams[0]) {
    // Both titles reduce to one distinctive CJK term (e.g. "初焰·钠宙" vs "钠宙") — weak but real signal.
    if (0.5 > score) {
      score = 0.5;
      reason = "cjk-term-equal";
    }
  }

  return { score: clamp01(score), reason };
}

/** Token containment for organizer strings ("SGLang、Datawhale、AMD" contains "SGLang"). */
function orgMatch(a: string, b: string): boolean {
  if (a.length < 3 || b.length < 3) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function editionConflict(a: string[], b: string[]): boolean {
  const numA = a.filter((x) => /^\d+$/.test(x) && !/^20\d{2}$/.test(x));
  const numB = b.filter((x) => /^\d+$/.test(x) && !/^20\d{2}$/.test(x));
  const yearA = a.filter((x) => /^20\d{2}$/.test(x));
  const yearB = b.filter((x) => /^20\d{2}$/.test(x));
  // Different explicit numbers ("hack55" vs "hack5") without a shared year → conflict.
  if (numA.length > 0 && numB.length > 0 && !numA.some((x) => numB.includes(x)) && !yearA.some((y) => yearB.includes(y))) return true;
  // Different years with same base and no shared month → likely a series edition, not a duplicate.
  if (yearA.length > 0 && yearB.length > 0 && !yearA.some((y) => yearB.includes(y))) return true;
  return false;
}

/**
 * Score how likely two events are the same real-world event.
 * Returns total in [0, 1]. Callers decide thresholds (auto-merge vs. review queue).
 */
export function scorePair(a: Prepared, b: Prepared): PairScore {
  const reasons: string[] = [];
  const title = titleSimilarity(a.t, b.t);
  let titleScore = title.score;
  const hasTitleReason = !!title.reason;
  if (title.reason) reasons.push(title.reason);

  const sameHost = !!(a.host && b.host && a.host === b.host);
  if (sameHost) reasons.push(`same-host:${a.host}`);
  const sameOrg = orgMatch(a.org, b.org);
  if (sameOrg) reasons.push("organizer-match");

  const dateCheck = datesCompatible(a.c, b.c);
  const dateOverlap = dateCheck.ok && dateCheck.overlapDays > 0;
  if (dateOverlap) reasons.push("date-overlap");

  // Edition / year conflict ("Hack XX 2026" vs "Hack XX 2027") — different editions unless dates say otherwise.
  const edConflict = editionConflict(a.t.editions, b.t.editions);
  if (edConflict) {
    titleScore = titleScore * 0.5;
    reasons.push("edition-mismatch");
  }

  let total = titleScore;
  // Organizer + overlapping dates corroborates a moderate title overlap, but cannot rescue unrelated titles.
  if (sameOrg && dateCheck.ok && titleScore >= 0.5) {
    total = Math.max(total, titleScore * 0.5 + 0.35);
    reasons.push("org+date");
  }
  if (sameHost && dateCheck.ok) {
    total = Math.max(total, titleScore * 0.7 + 0.3);
    if (titleScore < 0.5) reasons.push("host+date");
  }
  // Same title but clearly different windows / organizers / hosts → a recurring series, not a duplicate.
  if (titleScore >= 0.8 && !dateCheck.ok && !sameOrg && !sameHost) {
    total = titleScore * 0.45;
    reasons.push("title-match-but-dates-differ");
  }
  // How far apart are the two events (when both have dates)?
  let dateGapDays: number | null = null;
  if (a.c.start_date && b.c.start_date) {
    const as = Date.parse(a.c.start_date), ae = Date.parse(a.c.end_date ?? a.c.start_date);
    const bs = Date.parse(b.c.start_date), be = Date.parse(b.c.end_date ?? b.c.start_date);
    const latestStart = Math.max(as, bs);
    const earlierEnd = as <= bs ? ae : be;
    dateGapDays = latestStart > earlierEnd ? (latestStart - earlierEnd) / DAY : 0;
  }
  // Different countries with both known and not online → strong negative evidence.
  const bothGeo = a.c.country_code && b.c.country_code;
  const offline = a.c.mode !== "online" && b.c.mode !== "online";
  if (bothGeo && offline && a.c.country_code !== b.c.country_code && !hasTitleReason) {
    total *= 0.7;
    reasons.push("country-mismatch");
  }

  return {
    total: clamp01(total),
    titleScore: clamp01(titleScore),
    sameHost,
    sameOrg,
    dateCompatible: dateCheck.ok || !a.c.start_date || !b.c.start_date,
    dateGapDays,
    countryMismatch: !!(bothGeo && offline && a.c.country_code !== b.c.country_code),
    reasons,
  };
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

// ---------------------------------------------------------------------------
// Candidate generation
// ---------------------------------------------------------------------------

function blockingKeys(p: Prepared): string[] {
  const keys: string[] = [];
  for (const w of p.t.words) {
    if (w.length >= 4 && !/^\d+$/.test(w)) keys.push(`w:${w.slice(0, 5)}`);
  }
  if (p.t.base.length >= 4) keys.push(`b:${p.t.base.slice(0, 5)}`);
  if (p.host) keys.push(`h:${p.host}`);
  if (p.org.length >= 3) keys.push(`o:${p.org.slice(0, 8)}`);
  for (const bg of p.t.bigrams.slice(0, 4)) keys.push(`c:${bg}`);
  return keys;
}

export const REVIEW_THRESHOLD = 0.5;
export const STRONG_THRESHOLD = 0.72;

function sharesSource(a: DedupeCandidate, b: DedupeCandidate): boolean {
  const sa = a.sources ?? [];
  const sb = b.sources ?? [];
  if (sa.length === 0 || sb.length === 0) return false;
  const setB = new Set(sb);
  return sa.some((s) => setB.has(s));
}

/** Review-queue entry rule: solid score AND meaningful title overlap (never queue pairs that merely share an organizer). */
export function isReviewWorthy(s: { total: number; titleScore: number; reasons: string[] }): boolean {
  if (s.reasons.includes("edition-mismatch")) return false;
  if (s.titleScore < 0.55) return false;
  if (s.total >= REVIEW_THRESHOLD) return true;
  // Strong title match flagged as a recurrence (same name months apart) → let a human decide.
  if (s.reasons.includes("title-match-but-dates-differ")) return true;
  return false;
}

export interface CandidatePair {
  a: number;
  b: number;
  total: number;
  titleScore: number;
  reasons: string[];
}

/** Generate candidate duplicate pairs among events using blocking keys + scoring. */
export function findDuplicatePairs(events: DedupeCandidate[]): CandidatePair[] {
  const prepared = events.map(prepare);
  const buckets = new Map<string, number[]>();
  prepared.forEach((p, idx) => {
    for (const k of new Set(blockingKeys(p))) {
      const arr = buckets.get(k);
      if (arr) arr.push(idx);
      else buckets.set(k, [idx]);
    }
  });
  // Month buckets keep together events whose titles share nothing but happen the same month — only useful when small.
  const monthBuckets = new Map<string, number[]>();
  prepared.forEach((p, idx) => {
    if (!p.c.start_date) return;
    const k = `m:${p.c.start_date.slice(0, 7)}:${p.c.country_code ?? ""}`;
    const arr = monthBuckets.get(k);
    if (arr) arr.push(idx);
    else monthBuckets.set(k, [idx]);
  });
  for (const [k, arr] of monthBuckets) if (arr.length <= 40 && arr.length >= 2) buckets.set(k, arr);

  const seen = new Set<string>();
  const pairs: CandidatePair[] = [];
  for (const idxs of buckets.values()) {
    if (idxs.length < 2 || idxs.length > 250) continue;
    for (let i = 0; i < idxs.length; i++) {
      for (let j = i + 1; j < idxs.length; j++) {
        const a = Math.min(idxs[i], idxs[j]);
        const b = Math.max(idxs[i], idxs[j]);
        const key = `${a}:${b}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const score = scorePair(prepared[a], prepared[b]);
        // Cross-source dedupe: when both events are already carried by the same source,
        // that source itself treats them as two separate events (e.g. "Craft N Code Bihar"
        // vs "Craft N Code Punjab", or a recurring series) → never a merge candidate.
        if (sharesSource(events[a], events[b]) && !(score.titleScore >= 0.97 && score.total >= 0.9 && score.reasons.includes("date-overlap") && !score.reasons.includes("edition-mismatch"))) {
          continue;
        }
        // A same-name pair far apart in time is a different edition of a recurring series (e.g. "TechNova 2026" vs "TechNova 2027"),
        // and two offline events in different countries with the same name are different local editions.
        const staleSeries = score.reasons.includes("title-match-but-dates-differ") && ((score.dateGapDays ?? 0) > 120 || score.countryMismatch);
        if (!staleSeries && isReviewWorthy(score)) {
          pairs.push({ a: events[a].id, b: events[b].id, total: score.total, titleScore: score.titleScore, reasons: score.reasons });
        }
      }
    }
  }
  pairs.sort((x, y) => y.total - x.total);
  return pairs;
}

/**
 * Auto-merge is only allowed when the evidence is tight: a (near) identical base title
 * that agrees on dates or organizer/host, or organizer/host + compatible dates + substantial
 * title overlap. Everything else goes to the human review queue.
 */
export function eligibleForAutoMerge(p: { total: number; titleScore: number; reasons: string[] }): boolean {
  if (p.reasons.includes("edition-mismatch")) return false;
  const has = (prefix: string) => p.reasons.some((r) => r.startsWith(prefix));
  const titleStrong = p.titleScore >= 0.9;
  const titleGood = p.titleScore >= 0.8;
  if (titleStrong && (has("date-overlap") || has("organizer-match") || has("same-host") || has("base-title-equal"))) return true;
  if (titleGood && (has("organizer-match") || has("same-host")) && has("date-overlap")) return true;
  if (titleStrong && p.total >= STRONG_THRESHOLD && (has("date-overlap") || has("organizer-match") || has("same-host"))) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Slug + search text helpers
// ---------------------------------------------------------------------------

const SLUG_BASE_STOP = /\b(the|a|an|and|or|of|for|with|by|to|in|on|at|from|hackathon|hackathons|challenge|competition|contest|event|events|global|national|international|official|presents?|presented|powered)\b/gi;

export function slugify(title: string): string {
  const ascii = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(SLUG_BASE_STOP, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  const parts = ascii.split("-").filter(Boolean).slice(0, 7);
  return parts.join("-").slice(0, 64).replace(/-+$/g, "");
}

/** Slug for Chinese / non-ASCII titles: stable short hash of title + start date. */
export function fallbackSlug(title: string, startDate: string | null, salt: string): string {
  let hash = 0;
  const s = `${title}|${startDate ?? ""}`;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  const year = startDate ? startDate.slice(0, 4) : "";
  const base36 = hash.toString(36);
  // keep the slug short and readable
  return `ht-${year ? year + "-" : ""}${base36.slice(0, 6)}`;
}

/** Make a slug unique in the db. */
export function uniqueSlug(base: string, exists: (slug: string) => boolean): string {
  let slug = base || "event";
  if (!exists(slug)) return slug;
  for (let i = 2; i < 1000; i++) {
    const cand = `${base}-${i}`;
    if (!exists(cand)) return cand;
  }
  return `${base}-${Date.now().toString(36)}`;
}

// ---------------------------------------------------------------------------
// Field-level merge helpers (shared with merge.ts)
// ---------------------------------------------------------------------------

export interface MergeableFields {
  title: string;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  official_url: string | null;
  apply_url: string | null;
  city: string | null;
  country_code: string | null;
  mode: string;
  prize_raw: string | null;
  prize_cny: number | null;
  organizer: string | null;
  cover_image: string | null;
  description: string | null;
  summary: string | null;
  eligibility_raw: string | null;
  team_raw: string | null;
  fee_raw: string | null;
  cost: string;
  participants_count: number | null;
  source_count: number;
  last_verified_at: string | null;
  field_sources?: string;
}

export type FieldSourceMap = Record<string, string>;

export function computeQuality(ev: MergeableFields): number {
  const weights: Record<string, number> = {
    organizer: 10, start_date: 14, reg_deadline: 12, end_date: 4, mode: 8, city: 8, country_code: 4,
    description: 8, cover_image: 5, prize_cny: 8, eligibility_raw: 6, team_raw: 4, official_url: 8, apply_url: 3,
  };
  let score = 0;
  let max = 0;
  for (const [k, w] of Object.entries(weights)) {
    max += w;
    const v = (ev as unknown as Record<string, unknown>)[k];
    if (v !== null && v !== undefined && v !== "" && v !== "unknown") score += w;
  }
  return Math.round((score / max) * 100);
}

export function parseFieldSources(s: string | undefined): FieldSourceMap {
  return jsonParse<FieldSourceMap>(s ?? "{}", {});
}

export function safeStatusDate(ev: EventRow): { status: string; days_left: number | null; deadline_at: string | null } {
  const r = computeStatus({
    start_at: ev.start_at, end_at: ev.end_at, start_date: ev.start_date, end_date: ev.end_date,
    reg_deadline: ev.reg_deadline, reg_start_at: ev.reg_start_at,
  });
  return { status: r.status, days_left: r.daysLeft, deadline_at: r.deadlineAt };
}

export type { EventView };

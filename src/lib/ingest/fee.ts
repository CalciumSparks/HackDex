/**
 * Registration-fee extraction: turns free-text fee statements (Chinese / English)
 * into a structured, filterable fact.
 *
 * Priority:
 *   1. explicit amount ("每人 S$68", "报名费 ¥50", "Registration Fee: ₹200 per team") → paid + amount
 *   2. explicit zero / free ("免费参加", "0 报名费", "free to enter") → free
 *   3. vague paid ("a small registration fee") → paid, amount unknown
 *   4. nothing → unknown
 */

export type CostKind = "free" | "paid" | "unknown";

export interface FeeParsed {
  cost: CostKind;
  /** Fee amount in its original currency (per person unless `perTeam`). */
  amount: number | null;
  currency: string | null;
  /** CNY equivalent of the per-person amount, if known. */
  cny: number | null;
  /** true when the text says the fee is charged per team */
  perTeam: boolean;
  /** The sentence that produced the verdict (for display / audit). */
  evidence: string | null;
}

export const EMPTY_FEE: FeeParsed = { cost: "unknown", amount: null, currency: null, cny: null, perTeam: false, evidence: null };

const CURRENCY_SYMBOLS: [RegExp, string][] = [
  [/^(?:S\$|SG\$|SGD)/i, "SGD"],
  [/^(?:CA\$|C\$|CAD)/i, "CAD"],
  [/^(?:A\$|AU\$|AUD)/i, "AUD"],
  [/^(?:HK\$|HKD)/i, "HKD"],
  [/^(?:NT\$|TWD)/i, "TWD"],
  [/^(?:US\$|USD)/i, "USD"],
  [/^(?:₹|Rs\.?|INR)/i, "INR"],
  [/^(?:€|EUR)/i, "EUR"],
  [/^(?:£|GBP)/i, "GBP"],
  [/^(?:¥|￥|RMB|CNY)/i, "CNY"],
  [/^(?:RM|MYR)/i, "MYR"],
  [/^(?:₱|PHP)/i, "PHP"],
  [/^(?:฿|THB)/i, "THB"],
  [/^(?:\$)/, "USD"],
];

const WORD_CURRENCY: [RegExp, string][] = [
  [/\bSGD\b|新币|新加坡元/i, "SGD"],
  [/\bCAD\b|加元|加币/i, "CAD"],
  [/\bAUD\b|澳元/i, "AUD"],
  [/\bHKD\b|港元|港币/i, "HKD"],
  [/\bUSD\b|美元|美金/i, "USD"],
  [/\bEUR\b|欧元/i, "EUR"],
  [/\bGBP\b|英镑/i, "GBP"],
  [/\bINR\b|卢比/i, "INR"],
  [/\bMYR\b|马币|林吉特/i, "MYR"],
  [/\bCNY\b|\bRMB\b|人民币/i, "CNY"],
];

// --- free signals (explicit zero price or "free") ---
const FREE_PATTERNS: RegExp[] = [
  /免费参加|免费报名|免报名费|免报名费用|免收报名费|报名免费|参赛免费|全程免费|完全免费|免费参与|0\s*元?\s*报名费|0\s*报名费|报名费\s*[¥￥$]?\s*0(?![\d.])|无报名费|不收取报名费|不收费|免费入场|免费注册/,
  /\bfree\s+(?:to\s+)?(?:enter|join|participate|register|attend|admission|registration|event|hackathon|entry)\b/i,
  /\b(?:registration|entry|admission)\s+(?:is|are)\s+free\b/i,
  /\bno\s+(?:registration|entry|participation)\s+fee\b/i,
  /\bno\s+fee\b|\bfee[:\s]*\$?0(?![\d.])|\bzero\s+(?:registration|entry)\s+fee\b/i,
];

/** Contexts where "free" is NOT about the entry fee. */
const FREE_NOT_FEE = /(培训|课程|直播|讲座|沙龙|分享会|工作坊|试用|会员|领取|下载|素材|模板|优惠券|住宿|差旅|机票|餐|周边|纪念|swag|trial|webinar|course|workshop|template|credits?|membership|merch|shirt|travel|hotel|meal|shipping)/i;
/** Contexts where a number is NOT a registration fee. */
const AMOUNT_NOT_FEE = /(奖金|奖池|prize|award|grant|bounty|总奖|现金|报销|差旅|travel|住宿|酒店|机票|餐饮|交通|cost\s*cap|budget|预算|奖金池)/i;

// --- currency + amount pairs ---
export interface AmountHit { amount: number; currency: string; index: number; end: number }

export function extractAmounts(text: string): AmountHit[] {
  const out: AmountHit[] = [];
  // symbol (optional ISO code) + number: "S$68", "$CAD 25", "₹ 100", "¥50", "$25"
  const pre = /(S\$|SG\$|SGD|CA\$|C\$|CAD|A\$|AUD|HK\$|HKD|NT\$|TWD|US\$|USD|₹|Rs\.?|€|£|¥|￥|RM|₱|฿|\$)\s*([A-Z]{3})?\s*(\d[\d,]*(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = pre.exec(text)) !== null) {
    const amount = parseFloat(m[3].replace(/,/g, ""));
    if (!Number.isFinite(amount)) continue;
    let currency: string | null = m[2] ? m[2].toUpperCase() : null;
    if (!currency) for (const [re, code] of CURRENCY_SYMBOLS) if (re.test(m[1])) { currency = code; break; }
    if (currency) out.push({ amount, currency, index: m.index, end: m.index + m[0].length });
  }
  // number + word currency: "68 新币", "50 yuan", "25 USD", "68元/人"
  const post = /(\d[\d,]*(?:\.\d+)?)\s*(元|块|新币|新加坡元|美元|美金|欧元|英镑|港元|港币|人民币|SGD|CAD|AUD|HKD|USD|EUR|GBP|INR|CNY|RMB|MYR)\b/gi;
  while ((m = post.exec(text)) !== null) {
    let currency: string | null = null;
    if (/^[A-Z]{3}$/.test(m[2])) currency = m[2].toUpperCase() === "RMB" ? "CNY" : m[2].toUpperCase();
    else if (/元|块|人民币/.test(m[2])) currency = "CNY";
    if (!currency) for (const [re, code] of WORD_CURRENCY) if (re.test(m[2])) { currency = code; break; }
    if (!currency) continue;
    out.push({ amount: parseFloat(m[1].replace(/,/g, "")), currency, index: m.index, end: m.index + m[0].length });
  }
  // dedupe hits that overlap (e.g. "¥50" matched once as symbol pair)
  const sorted = out.sort((a, b) => a.index - b.index);
  const dedup: AmountHit[] = [];
  for (const h of sorted) if (!dedup.some((d) => Math.abs(d.index - h.index) < 2 && d.amount === h.amount)) dedup.push(h);
  return dedup;
}

/** Words that introduce a fee statement. Kept tight on purpose: "cost" alone is too generic. */
const FEE_KEYWORD = /(报名费|报名费用|参赛费|参赛费用|注册费|会费|门票|入场费|registration\s+fee|entry\s+fee|participation\s+fee|event\s+fee|ticket(?:\s+price)?|admission(?:\s+fee)?|\bfee\b|\bprice\b|费用|收费)/gi;
const PER_TEAM = /(每队|按队|per\s+team|team\s+fee|per\s+team\s+of|每支队伍|每个团队)/i;

/** Sentence around an index (bounded by punctuation, capped to a ~150-char window around the match). */
function sentenceAt(text: string, index: number): string {
  const before = text.slice(0, index);
  const start = Math.max(
    before.lastIndexOf("。"), before.lastIndexOf("."), before.lastIndexOf("\n"), before.lastIndexOf("；"),
    before.lastIndexOf(";"), before.lastIndexOf("！"), before.lastIndexOf("!"), before.lastIndexOf("•"),
    before.lastIndexOf("·"), before.lastIndexOf("|"), before.lastIndexOf("｜"), index - 80,
  );
  const after = text.slice(index);
  const endMatch = after.match(/[。\n；;！!•·|｜]/);
  const end = endMatch ? index + (endMatch.index ?? 0) + 1 : Math.min(text.length, index + 80);
  return text.slice(Math.max(0, start + 1), Math.min(text.length, end)).replace(/\s+/g, " ").trim();
}

/** True when the character span between two indices contains a sentence boundary. */
function crossesBoundary(text: string, from: number, to: number): boolean {
  const seg = text.slice(Math.max(0, from), Math.max(from, to));
  return /[。\n；;！!•·|｜]/.test(seg) || /\.\s/.test(seg) || /\.$/.test(seg);
}

/**
 * Extract fee information from free text (description, eligibility notes, title).
 */
export function parseFeeText(text: string | null | undefined): FeeParsed {
  if (!text) return EMPTY_FEE;
  const t = text.replace(/\s+/g, " ");

  const amounts = extractAmounts(t);
  // For each amount, see whether a fee keyword introduces it closely; score by distance.
  let best: { hit: AmountHit; keyword: string; distance: number } | null = null;
  for (const a of amounts) {
    if (a.amount <= 0) continue;
    // locate nearest preceding fee keyword (within 36 chars, same sentence) or following one (within 12 chars, e.g. "¥50 报名费")
    let localBest: { keyword: string; distance: number } | null = null;
    FEE_KEYWORD.lastIndex = 0;
    let km: RegExpExecArray | null;
    while ((km = FEE_KEYWORD.exec(t)) !== null) {
      const kStart = km.index;
      const kEnd = km.index + km[0].length;
      if (kEnd <= a.index) {
        const gap = a.index - kEnd;
        if (gap <= 36 && !crossesBoundary(t, kEnd, a.index)) {
          const d = gap;
          if (!localBest || d < localBest.distance) localBest = { keyword: km[0], distance: d };
        }
      } else if (kStart >= a.end) {
        const gap = kStart - a.end;
        if (gap <= 12 && !crossesBoundary(t, a.end, kStart)) {
          const d = gap + 4;
          if (!localBest || d < localBest.distance) localBest = { keyword: km[0], distance: d };
        }
      } else {
        // keyword overlaps the amount span (e.g. "Fee: ₹2,500")
        if (!localBest || localBest.distance > 2) localBest = { keyword: km[0], distance: 2 };
      }
    }
    if (!localBest) continue;
    const sentence = sentenceAt(t, a.index);
    // Reject if the sentence is clearly about prize / travel / budget rather than a fee.
    const feePos = sentence.search(FEE_KEYWORD);
    const exclMatch = AMOUNT_NOT_FEE.exec(sentence);
    if (exclMatch && (feePos < 0 || exclMatch.index < feePos)) continue;
    if (!best || localBest.distance < best.distance) best = { hit: a, keyword: localBest.keyword, distance: localBest.distance };
  }

  if (best) {
    const sentence = sentenceAt(t, best.hit.index);
    return {
      cost: "paid",
      amount: best.hit.amount,
      currency: best.hit.currency,
      cny: null, // converted by caller via toCny
      perTeam: PER_TEAM.test(sentence),
      evidence: sentence.slice(0, 160),
    };
  }

  // Explicit free statements (keyword must sit in a sentence NOT about perks/training/travel,
  // unless the phrase itself is fee-specific like "registration is free").
  const explicitFreePhrase = /(registration|entry|admission)[^.]{0,12}free|free\s+(?:registration|entry|admission)|no\s+(?:registration|entry|participation)?\s*fee/i;
  for (const re of FREE_PATTERNS) {
    const m = re.exec(t);
    if (!m) continue;
    const sentence = sentenceAt(t, m.index);
    if (explicitFreePhrase.test(m[0])) {
      return { cost: "free", amount: 0, currency: null, cny: 0, perTeam: false, evidence: sentence.slice(0, 160) };
    }
    if (FREE_NOT_FEE.test(sentence) && !/(报名费|registration\s+fee|entry\s+fee)/i.test(sentence)) continue;
    return { cost: "free", amount: 0, currency: null, cny: 0, perTeam: false, evidence: sentence.slice(0, 160) };
  }

  // Vague paid language without an amount.
  const vague = t.match(/收取一定的?(?:报名|参赛)?费|small\s+(?:registration|entry)\s+fee|registration fee applies|paid event|付费参加|需付费|收取报名费|收费活动|报名费\s*[：:]\s*(?:见官网|详询|待定|另计)/i);
  if (vague && vague.index !== undefined) {
    return { cost: "paid", amount: null, currency: null, cny: null, perTeam: false, evidence: sentenceAt(t, vague.index).slice(0, 160) };
  }

  return EMPTY_FEE;
}

/** Parse a structured fee given by a submission form ("免费" / "50 CNY" / "S$68/人"). */
export function parseFeeInput(raw: string | null | undefined): FeeParsed {
  if (!raw) return EMPTY_FEE;
  const s = raw.trim();
  if (!s) return EMPTY_FEE;
  if (/^(免费|free|0|none|无|不需要)$/i.test(s)) return { cost: "free", amount: 0, currency: null, cny: 0, perTeam: false, evidence: s };
  // Structured input: run the amount parser first so "免费，但需缴纳 ¥100 押金" stays paid…
  const parsed = parseFeeText(`报名费 ${s}`);
  if (parsed.cost !== "unknown") return { ...parsed, evidence: s.slice(0, 120) };
  const amounts = extractAmounts(s);
  if (amounts.length > 0) return { cost: "paid", amount: amounts[0].amount, currency: amounts[0].currency, cny: null, perTeam: PER_TEAM.test(s), evidence: s.slice(0, 120) };
  // …then treat a free-word value ("免费活动", "免费入场") as free.
  if (/免费|不收费|免报名费|\bfree\b/i.test(s)) return { cost: "free", amount: 0, currency: null, cny: 0, perTeam: false, evidence: s.slice(0, 120) };
  // Unrecognised text without any free/amount signal is not assumed to be paid.
  return EMPTY_FEE;
}

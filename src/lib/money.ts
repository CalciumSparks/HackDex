/**
 * Prize money parsing + currency conversion (all CN storefront-facing).
 * Rates are indicative and only used to make cross-currency prizes comparable;
 * the original prize text is always kept in `prizeRaw` for display.
 */

const DAY_MS = 86_400_000;

type CurrencyCode =
  | "USD" | "EUR" | "GBP" | "CNY" | "JPY" | "KRW" | "INR" | "IDR" | "MYR" | "THB" | "VND" | "PHP"
  | "SGD" | "HKD" | "TWD" | "CAD" | "AUD" | "NZD" | "CHF" | "SEK" | "NOK" | "DKK" | "PLN" | "CZK"
  | "RUB" | "TRY" | "BRL" | "MXN" | "ARS" | "CLP" | "COP" | "PEN" | "ZAR" | "NGN" | "KES" | "AED"
  | "SAR" | "ILS" | "PKR" | "BDT" | "LKR" | "UAH" | "RON" | "BGN" | "HUF" | "USDT" | "USDC" | "ETH" | "SOL";

/** Approximate CNY value of 1 unit of each currency. */
export const CNY_RATES: Record<string, number> = {
  USD: 7.2, USDT: 7.2, USDC: 7.2,
  EUR: 7.8, GBP: 9.1,
  CNY: 1, JPY: 0.048, KRW: 0.0052,
  INR: 0.086, PKR: 0.026, BDT: 0.065, LKR: 0.025,
  IDR: 0.00045, MYR: 1.6, THB: 0.2, VND: 0.00028, PHP: 0.125, SGD: 5.4,
  HKD: 0.92, TWD: 0.225, CAD: 5.2, AUD: 4.7, NZD: 4.3,
  CHF: 8.1, SEK: 0.68, NOK: 0.66, DKK: 1.04, PLN: 1.8, CZK: 0.31, HUF: 0.02,
  RUB: 0.08, TRY: 0.21, UAH: 0.17, RON: 1.55, BGN: 4.0,
  BRL: 1.3, MXN: 0.38, ARS: 0.006, CLP: 0.0075, COP: 0.0017, PEN: 2.0,
  ZAR: 0.39, NGN: 0.0047, KES: 0.056, EGP: 0.15, MAD: 0.72, AED: 1.96, SAR: 1.92, QAR: 1.98, ILS: 1.95,
  // Non-cash tokens: valued as 0 because their CNY worth is not knowable.
  ETH: 0, SOL: 0,
};

const SYMBOL_TO_CODE: [RegExp, string][] = [
  [/^(?:USDT|usdt)\b/, "USDT"],
  [/^(?:USDC|usdc)\b/, "USDC"],
  [/^(?:CA\$|C\$|CAD|can\$)/i, "CAD"],
  [/^(?:A\$|AU\$|AUD)/i, "AUD"],
  [/^(?:NZ\$|NZD)/i, "NZD"],
  [/^(?:S\$|SG\$|SGD)/i, "SGD"],
  [/^(?:HK\$|HKD)/i, "HKD"],
  [/^(?:NT\$|TWD)/i, "TWD"],
  [/^(?:R\$|BRL)/i, "BRL"],
  [/^(?:RM|MYR)\b/i, "MYR"],
  [/^(?:₹|Rs\.?|INR)/i, "INR"],
  [/^(?:€|EUR)/i, "EUR"],
  [/^(?:£|GBP)/i, "GBP"],
  [/^(?:¥|￥|RMB|CNY)/i, "CNY"],
  [/^(?:JPY|円)/i, "JPY"],
  [/^(?:₩|KRW)/i, "KRW"],
  [/^(?:₽|RUB)/i, "RUB"],
  [/^(?:₺|TRY)/i, "TRY"],
  [/^(?:฿|THB)/i, "THB"],
  [/^(?:₫|VND)/i, "VND"],
  [/^(?:₱|PHP)/i, "PHP"],
  [/^(?:₦|NGN)/i, "NGN"],
  [/^(?:₪|ILS)/i, "ILS"],
  [/^(?:AED)\b/i, "AED"],
  [/^(?:SAR)\b/i, "SAR"],
  [/^(?:ZAR|R)\b/i, "ZAR"],
  [/^(?:\$)/, "USD"],
];

const WORD_CODE = /\b(USD|EUR|GBP|CAD|AUD|SGD|HKD|TWD|INR|JPY|KRW|CNY|RMB|CHF|SEK|NOK|DKK|PLN|BRL|MXN|NGN|KES|ZAR|AED|TRY|ILS|USDT|USDC)\b/i;
const CN_CURRENCY: [RegExp, string][] = [
  [/美元|美金|usd/i, "USD"],
  [/欧元|eur/i, "EUR"],
  [/英镑|gbp/i, "GBP"],
  [/日元|jpy/i, "JPY"],
  [/港元|港币|hkd/i, "HKD"],
  [/新台币|台币|twd/i, "TWD"],
  [/新币|新加坡元|sgd/i, "SGD"],
  [/加元|加币|cad/i, "CAD"],
  [/澳元|aud/i, "AUD"],
  [/卢比|inr/i, "INR"],
  [/韩元|krw/i, "KRW"],
  [/人民币|元|rmb|cny/i, "CNY"],
  [/usdt/i, "USDT"],
  [/usdc/i, "USDC"],
];

export interface PrizeParsed {
  raw: string;
  amount: number | null;
  currency: string | null;
  /** CNY equivalent, rounded to whole yuan. null when unknown / non-cash. */
  cny: number | null;
}

export function toCny(amount: number | null, currency: string | null): number | null {
  if (amount === null || !currency) return null;
  const rate = CNY_RATES[currency.toUpperCase()];
  if (rate === undefined || rate === 0) return null;
  return Math.round(amount * rate);
}

function cleanNumber(s: string): number | null {
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function applyMagnitude(n: number, mag: string | undefined): number {
  if (!mag) return n;
  switch (mag.toLowerCase()) {
    case "k": case "千": return n * 1e3;
    case "万": return n * 1e4;
    case "m": case "百万": return n * 1e6;
    case "亿": return n * 1e8;
    case "b": case "bn": return n * 1e9;
    default: return n;
  }
}

/**
 * Extract a headline prize amount from free text (mostly Chinese prize pool blurbs
 * and Devpost's `$<span data-currency-value>12,000</span>` markup).
 */
export function parsePrizeText(rawInput: string | null | undefined, hintCurrency?: string | null): PrizeParsed {
  const raw = (rawInput ?? "").toString();
  const empty: PrizeParsed = { raw: raw || "", amount: null, currency: null, cny: null };
  if (!raw.trim()) return empty;

  // Stripped version: remove HTML tags but keep currency symbols/text.
  const text = raw
    .replace(/<span[^>]*data-currency-value[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  interface Cand { amount: number; currency: string; index: number; inSum: boolean; kind: "pool" | "tier" | "single" }
  const cands: Cand[] = [];

  // 1) Symbol/label prefixed amounts: $12,000 / $CAD 1,050 / ₹ 1,000 / €500 / ¥10000 / $150K / USD 3,000
  const prefixRe = /(USDT|USDC|CA\$|C\$|A\$|AU\$|NZ\$|S\$|SG\$|HK\$|NT\$|R\$|RM|₹|Rs\.?|€|£|¥|￥|₩|₽|₺|฿|₫|₱|₦|₪|\$)\s*(CAD|AUD|NZD|SGD|HKD|TWD|BRL|MYR|INR|EUR|GBP|CNY|JPY|KRW|RUB|TRY|THB|VND|PHP|NGN|ILS|AED|SAR|ZAR|USD|USDT|USDC)?\s*([\d][\d,]*(?:\.\d+)?)\s*([kKmM万]|bn)?(?:\s*(CAD|AUD|NZD|SGD|HKD|TWD|INR|EUR|GBP|CNY|JPY|KRW|USD|USDT|USDC)\b)?/g;
  let m: RegExpExecArray | null;
  while ((m = prefixRe.exec(text)) !== null) {
    const sym = m[1];
    const wordAfter = m[2] || m[5];
    const n = cleanNumber(m[3]);
    if (n === null) continue;
    let currency = wordAfter ? wordAfter.toUpperCase() : null;
    if (!currency) {
      for (const [re, code] of SYMBOL_TO_CODE) {
        if (re.test(sym)) { currency = code; break; }
      }
    }
    if (!currency && hintCurrency) currency = hintCurrency.toUpperCase();
    if (!currency) continue;
    // "R" alone is ambiguous; ignore unless matched a real symbol.
    cands.push({ amount: applyMagnitude(n, m[4]), currency, index: m.index, inSum: false, kind: "single" });
  }

  // 2) Word-currency + amount: "USD 5,000", "10,000 USDT", "5,000 美元"
  const suffixRe = /([\d][\d,]*(?:\.\d+)?)\s*(万|亿)?\s*(USD|USDT|USDC|EUR|GBP|CAD|AUD|SGD|HKD|INR|JPY|KRW|美元|美金|欧元|英镑|日元|港元|港币|元|万元|亿元|人民币|RMB|CNY|卢比|新币|澳元|加元)\b/gi;
  while ((m = suffixRe.exec(text)) !== null) {
    const n = cleanNumber(m[1]);
    if (n === null) continue;
    let currency: string | null = null;
    const unitWord = m[3];
    const chk = unitWord.match(/^[A-Z]+$/i) ? unitWord.toUpperCase() : null;
    if (chk && CNY_RATES[chk] !== undefined) currency = chk === "RMB" ? "CNY" : chk;
    if (!currency) {
      for (const [re, code] of CN_CURRENCY) if (re.test(m[3])) { currency = code; break; }
    }
    if (!currency) continue;
    let amount = applyMagnitude(n, m[2]);
    if (/^万/.test(m[2] || "") && /元/.test(m[3])) {
      // "20 万元" → m[2]=万, m[3]=元 → 20*10000 already handled
    }
    cands.push({ amount, currency, index: m.index, inSum: false, kind: "single" });
  }

  // 3) "20 万元" / "10万" style (amount + 万/亿 + 元/块/RMB)
  const cnRe = /([\d][\d,]*(?:\.\d+)?)\s*(万|亿)\s*(?:元|块|人民币|RMB|CNY|\+|（|\(|【|\[|现金|奖金|总|，|,|\s|$)/g;
  while ((m = cnRe.exec(text)) !== null) {
    const n = cleanNumber(m[1]);
    if (n === null) continue;
    cands.push({ amount: applyMagnitude(n, m[2]), currency: guessCurrencyFromContext(text, m.index) ?? (hintCurrency?.toUpperCase() || "CNY"), index: m.index, inSum: false, kind: "single" });
  }

  if (cands.length === 0) {
    // Bare numbers with hint currency: "registration 1,050"
    if (hintCurrency) {
      const bare = text.match(/([\d][\d,]*(?:\.\d+)?)\s*([kKmM])?/);
      if (bare) {
        const n = cleanNumber(bare[1]);
        if (n !== null && n > 0) {
          const amount = applyMagnitude(n, bare[2]);
          return { raw, amount, currency: hintCurrency.toUpperCase(), cny: toCny(amount, hintCurrency) };
        }
      }
    }
    return empty;
  }

  // Dedupe overlapping matches (same amount at nearby index).
  const uniq: Cand[] = [];
  for (const c of cands.sort((a, b) => a.index - b.index)) {
    const dup = uniq.find((u) => Math.abs(u.amount - c.amount) < 1 && Math.abs(u.index - c.index) < 12);
    if (!dup) uniq.push(c);
  }

  // Classify: pool keywords vs. per-rank tiers.
  const poolKw = /(总奖池|奖池|总奖金|奖金总额|奖金池|奖金总值|现金总额|奖金额度|合计奖金|奖金合计|总额|总价值|奖励总值|总奖金池|奖金规模|pools?|total prize|prize pool|total awards?)/i;
  const tierKw = /(一等奖|二等奖|三等奖|第一名|第二名|第三名|冠军|亚军|季军|1st|2nd|3rd|first place|second place|third place|winner|runner[- ]up|honorable|track winner|4th|5th|优胜奖|金奖|银奖|铜奖|best |award)/i;

  for (const c of uniq) {
    const before = text.slice(Math.max(0, c.index - 24), c.index);
    const after = text.slice(c.index, c.index + 40);
    if (poolKw.test(before) || poolKw.test(after)) c.kind = "pool";
    else if (tierKw.test(before)) c.kind = "tier";
  }

  // Prefer a pool-declared number (max of pool candidates).
  let pool = uniq.filter((c) => c.kind === "pool");
  let chosen: Cand | null = null;
  if (pool.length > 0) {
    // Largest CNY equivalent pool declaration.
    pool = pool.filter((c) => c.amount > 0);
    if (pool.length > 0) {
      pool.sort((a, b) => (toCny(b.amount, b.currency) ?? b.amount) - (toCny(a.amount, a.currency) ?? a.amount));
      chosen = pool[0];
    }
  }
  if (!chosen) {
    // Sum of tier prizes when several distinct rank-tier amounts exist for the same currency.
    const tiers = uniq.filter((c) => c.kind === "tier" && c.amount > 0);
    if (tiers.length >= 2) {
      const byCur = new Map<string, number>();
      for (const t of tiers) byCur.set(t.currency, (byCur.get(t.currency) ?? 0) + t.amount);
      let best: [string, number] | null = null;
      for (const [cur, sum] of byCur) {
        if (!best || sum > best[1]) best = [cur, sum];
      }
      if (best) chosen = { amount: Math.round(best[1]), currency: best[0], index: tiers[0].index, inSum: true, kind: "tier" };
    }
  }
  if (!chosen) {
    const positive = uniq.filter((c) => c.amount > 0);
    if (positive.length === 0) {
      return { raw, amount: 0, currency: uniq[0].currency, cny: 0 };
    }
    // No pool total and no tier list: take the first-mentioned amount — that is how
    // headlines are written ("冲刺结束获 $150K，下一里程碑再承诺 $250K" → 150K).
    chosen = positive[0];
  }
  if (!chosen) return empty;

  return {
    raw,
    amount: chosen.amount,
    currency: chosen.currency,
    cny: toCny(chosen.amount, chosen.currency),
  };
}

function guessCurrencyFromContext(text: string, index: number): string | null {
  const around = text.slice(Math.max(0, index - 16), index + 40);
  for (const [re, code] of CN_CURRENCY) {
    if (code === "CNY") continue; // default, checked first would swallow everything
    if (re.test(around)) return code;
  }
  if (/美元|美金|usd|\$/i.test(around)) return "USD";
  return null;
}

/** Sum cash prizes in Unstop's structured list. */
export function sumUnstopPrizes(prizes: unknown): { amount: number | null; currency: string | null } {
  if (!Array.isArray(prizes)) return { amount: null, currency: null };
  let total = 0;
  let currency: string | null = null;
  for (const p of prizes as Record<string, unknown>[]) {
    const cash = typeof p?.cash === "number" ? p.cash : typeof p?.cash === "string" ? cleanNumber(p.cash) : null;
    if (cash && cash > 0 && String(p?.prize_type || "").toLowerCase() !== "kind") {
      total += cash;
      if (typeof p?.currencyCode === "string") currency = p.currencyCode.toUpperCase();
    }
  }
  if (total <= 0) return { amount: null, currency };
  return { amount: total, currency };
}

/** Format CNY amount compactly: 12万, 3,500, etc. */
export function formatCny(cny: number | null): string {
  if (cny === null) return "";
  if (cny >= 100_000_000) return `${(cny / 100_000_000).toFixed(cny % 100_000_000 === 0 ? 0 : 1)} 亿`;
  if (cny >= 10_000) {
    const w = cny / 10_000;
    return `${w >= 100 ? Math.round(w) : Math.round(w * 10) / 10} 万`;
  }
  return Math.round(cny).toLocaleString("en-US");
}

export { DAY_MS };

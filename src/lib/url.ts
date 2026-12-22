/**
 * Client-safe URL helpers for the search pages.
 * All filter state lives in the query string so results are shareable, SSR-able
 * and work without JavaScript.
 */

export type SearchParamRecord = Record<string, string | string[] | undefined>;

function first(sp: SearchParamRecord, k: string): string {
  const v = sp[k];
  return Array.isArray(v) ? v[0] ?? "" : v ?? "";
}

function list(sp: SearchParamRecord, k: string): string[] {
  const v = sp[k];
  if (!v) return [];
  return (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim()).filter(Boolean);
}

type Mutate = (p: URLSearchParams, key: string, current: string[]) => void;

/** Add or remove a value in a comma-separated multi-value param. Resets `page`. */
export function toggleParam(sp: SearchParamRecord, key: string, value: string, basePath = "/"): string {
  const p = new URLSearchParams();
  // Copy all existing params faithfully.
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) p.set(k, v.join(","));
    else p.set(k, v);
  }
  const cur = list(sp, key);
  const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
  if (next.length) p.set(key, next.join(","));
  else p.delete(key);
  p.delete("page");
  return `${basePath}?${p.toString()}`;
}

/** Set a single-value param (empty string deletes it). Resets `page`. */
export function setParam(sp: SearchParamRecord, key: string, value: string, basePath = "/"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) p.set(k, v.join(","));
    else p.set(k, v);
  }
  if (value) p.set(key, value);
  else p.delete(key);
  if (key !== "page") p.delete("page");
  const qs = p.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** Remove several params at once. */
export function clearParams(sp: SearchParamRecord, keys: string[], basePath = "/"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || keys.includes(k)) continue;
    if (Array.isArray(v)) p.set(k, v.join(","));
    else p.set(k, v);
  }
  p.delete("page");
  const qs = p.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export interface ActiveFilterChip {
  key: string;
  label: string;
  /** URL that removes this chip */
  href: string;
}

export const FACET_LABELS: Record<string, string> = {
  category: "赛道",
  mode: "形式",
  status: "状态",
  continent: "大洲",
  country: "国家/地区",
  city: "城市",
  elig: "参赛资格",
  prize: "奖金",
  closing: "截止时间",
  from: "开始于",
  to: "不晚于",
  free: "费用",
  fee: "报名费",
  source: "来源",
};

const STATUS_ZH: Record<string, string> = {
  open: "报名中", closing_soon: "即将截止", upcoming: "即将开放", ongoing: "进行中", closed: "报名截止", ended: "已结束", unknown: "时间待定",
};
const MODE_ZH: Record<string, string> = { online: "线上", offline: "线下", hybrid: "线上 + 线下", unknown: "未说明" };
const ELIG_ZH: Record<string, string> = { students: "在校学生", professionals: "职场人士", open: "不限身份", high_school: "高中生", diversity: "多元友好" };
const CONT_ZH: Record<string, string> = { asia: "亚洲", europe: "欧洲", "north-america": "北美洲", "south-america": "南美洲", africa: "非洲", oceania: "大洋洲", online: "线上" };

export const CATEGORY_ZH: Record<string, string> = {
  ai: "AI 与大模型", web3: "Web3 与区块链", fintech: "金融科技", health: "医疗健康", gaming: "游戏与娱乐",
  education: "教育", devtools: "开发者工具", social: "社会与可持续", enterprise: "企业与效率", data: "数据科学",
  security: "网络安全", hardware: "硬件与机器人", design: "设计与创意",
};

export function describeValue(key: string, value: string, extra?: { countries?: Record<string, string>; sources?: Record<string, string> }): string {
  switch (key) {
    case "category": return CATEGORY_ZH[value] ?? value;
    case "mode": return MODE_ZH[value] ?? value;
    case "status": return STATUS_ZH[value] ?? value;
    case "elig": return ELIG_ZH[value] ?? value;
    case "continent": return CONT_ZH[value] ?? value;
    case "country": return extra?.countries?.[value] ?? value;
    case "source": return extra?.sources?.[value] ?? value;
    case "prize": {
      const n = Number(value);
      if (n === 0) return "有现金奖金";
      return `≥ ¥${n >= 10000 ? `${n / 10000} 万` : n}`;
    }
    case "closing": return `${value} 天内截止`;
    case "free": return value === "1" ? "免费参加" : value;
    case "fee": return value === "free" ? "免费参加" : value === "paid" ? "需要报名费" : value === "amount" ? "已知报名费金额" : value;
    default: return value;
  }
}

/** Build the list of active filter chips with removal links. */
export function activeChips(sp: SearchParamRecord, basePath = "/", extra?: { countries?: Record<string, string>; sources?: Record<string, string> }): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  const multiKeys = ["category", "mode", "status", "elig", "continent", "country", "city", "source"];
  for (const key of multiKeys) {
    for (const v of list(sp, key)) {
      chips.push({ key: `${key}:${v}`, label: describeValue(key, v, extra), href: toggleParam(sp, key, v, basePath) });
    }
  }
  const prize = first(sp, "prize");
  if (prize) chips.push({ key: "prize", label: describeValue("prize", prize), href: clearParams(sp, ["prize"], basePath) });
  const closing = first(sp, "closing");
  if (closing) chips.push({ key: "closing", label: describeValue("closing", closing), href: clearParams(sp, ["closing"], basePath) });
  const from = first(sp, "from");
  if (from) chips.push({ key: "from", label: `开始于 ${from} 之后`, href: clearParams(sp, ["from"], basePath) });
  const to = first(sp, "to");
  if (to) chips.push({ key: "to", label: `开始于 ${to} 之前`, href: clearParams(sp, ["to"], basePath) });
  if (first(sp, "free") === "1") chips.push({ key: "free", label: "免费参加", href: clearParams(sp, ["free"], basePath) });
  const fee = first(sp, "fee");
  if (fee) chips.push({ key: "fee", label: describeValue("fee", fee), href: clearParams(sp, ["fee"], basePath) });
  return chips;
}

export { first as paramFirst, list as paramList };

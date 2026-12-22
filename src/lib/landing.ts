/**
 * Helpers for the programmatic SEO landing pages: /cities/[city], /topics/[slug], /countries/[code].
 * Keeps URL encoding, lookup tables and copy generation in one place.
 */
import { CATEGORIES, CATEGORY_BY_SLUG } from "./taxonomy";
import { CITIES, countryByCode, findCity, type CountryInfo } from "./geo";

export const TOPIC_INTROS: Record<string, string> = {
  ai: "围绕 AI 与大模型主题的黑客松、智能体挑战赛和模型竞赛。覆盖从 Prompt / Agent 应用开发、模型微调与推理优化，到企业级 AI 落地项目的各类赛题，适合希望把 AI 能力做成真实产品的开发者。",
  web3: "Web3 与区块链方向的黑客松和 Buildathon。赛题通常围绕智能合约、DeFi、NFT、DAO、链上数据与跨链应用，许多赛事由公链基金会或协议团队主办并设有 Grant 类奖励。",
  fintech: "金融科技方向的挑战赛：支付、银行、保险、量化交易、财税与合规科技。赛题常见于银行、交易所与支付公司的开放 API 或真实业务数据，适合有金融与技术交叉背景的团队。",
  health: "医疗健康与生物科技方向的黑客松。包括数字医疗、可穿戴与大健康、药物发现、临床数据处理、心理健康与长寿科技等命题，常由医院、高校与医疗科技公司联合出题。",
  gaming: "游戏与互动娱乐方向的黑客松、Game Jam 与 XR 挑战赛。从独立游戏开发、电竞工具，到 VR/AR 体验与游戏化产品，适合设计师、美术与程序组成的跨职能小团队。",
  education: "教育方向的黑客松与创新赛：EdTech 产品、学习科学、校园工具、教育公平与 AI 辅导。许多赛事面向在校学生或教师团队，奖金之外也看重落地场景与可实施性。",
  devtools: "开发者工具、云原生与开源方向的黑客松。赛题常见 API/SDK 集成、Serverless、可观测性、低代码平台、CI/CD 与 AI 编程助手，适合工程能力强的个人或小队。",
  social: "社会公益与可持续方向的黑客松。涵盖气候与碳中和技术、环保、无障碍、乡村振兴、公益数字化与非营利组织命题，强调真实社会问题与技术方案的结合。",
  enterprise: "企业与效率方向的黑客松：协同办公、营销增长、销售与运营自动化、B2B SaaS 与工作流产品。许多赛题由企业直接提供真实业务场景或 API 接口。",
  data: "数据科学与分析方向的黑客松和算法竞赛。包括数据挖掘、可视化、数据工程、统计建模与量子计算等方向，奖品与榜单成绩往往是这类赛事的重要激励。",
  security: "网络安全方向的黑客松与攻防赛。涵盖信息安全、隐私计算、渗透测试、零信任、CTF 与漏洞挖掘，适合对安全攻防与系统底层感兴趣的工程师。",
  hardware: "硬件与机器人方向的黑客松：物联网、嵌入式、机器人、无人机、可穿戴设备与具身智能。此类赛事通常要求现场制作可演示的物理原型。",
  design: "设计与创意方向的黑客松：UI/UX 设计冲刺、创意编程、音乐/影像/内容创作与品牌设计挑战，欢迎设计师、艺术家与开发者组队参加。",
};

export function topicInfo(slug: string): { slug: string; zh: string; en: string; color: string; intro: string } | null {
  const c = CATEGORY_BY_SLUG[slug];
  if (!c) return null;
  return { slug: c.slug, zh: c.zh, en: c.en, color: c.color, intro: TOPIC_INTROS[slug] ?? `${c.zh}方向的黑客松与相关赛事。` };
}

export function topicList(): { slug: string; zh: string; en: string; color: string }[] {
  return CATEGORIES.map((c) => ({ slug: c.slug, zh: c.zh, en: c.en, color: c.color }));
}

/** Normalise a city route param: prefer the canonical zh label from the geo table. */
export function resolveCityParam(param: string): { zh: string; en: string; country: string; found: boolean } {
  const raw = param.trim();
  const c = findCity(raw) ?? findCity(decodeURIComponent(raw));
  if (c) {
    const co = countryByCode(c.country);
    return { zh: c.zh, en: c.en, country: co?.zh ?? c.country, found: true };
  }
  return { zh: raw, en: raw, country: "", found: false };
}

export function resolveCountryParam(param: string): CountryInfo | null {
  return countryByCode(param.trim());
}

export function cityHref(zh: string): string {
  return `/cities/${encodeURIComponent(zh)}`;
}

export function topicHref(slug: string): string {
  return `/topics/${slug}`;
}

export function countryHref(code: string): string {
  return `/countries/${code.toLowerCase()}`;
}

export function cityCountryLabel(zh: string): string {
  const c = findCity(zh);
  if (!c) return "";
  return countryByCode(c.country)?.zh ?? c.country;
}

/** Cities in the geo table that belong to a country code, in table order. */
export function citiesOfCountry(code: string): { zh: string; en: string }[] {
  return CITIES.filter((c) => c.country === code).map((c) => ({ zh: c.zh, en: c.en }));
}

export function siteBase(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/** Rough price hint shown in the OG card / intro. */
export function nextDeadlineLabel(dates: (string | null | undefined)[]): string | null {
  const valid = dates.filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
  return valid[0] ?? null;
}

export function eventLocationLabel(e: { mode: string; city: string | null; country: string | null }): string {
  if (e.mode === "online") return "线上";
  return e.city ?? e.country ?? "地点待定";
}

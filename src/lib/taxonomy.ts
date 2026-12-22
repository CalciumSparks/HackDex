/**
 * HackDex controlled vocabulary.
 * Shared by the ingestion pipeline (keyword classifier + normalisation) and the UI.
 * No Node-only imports here so it is safe to use in client components.
 */

export type Mode = "online" | "offline" | "hybrid" | "unknown";

export type Status =
  | "upcoming"
  | "open"
  | "closing_soon"
  | "ongoing"
  | "closed"
  | "ended"
  | "unknown";

export interface CategoryDef {
  slug: string;
  zh: string;
  en: string;
  color: string;
  /** regex tested (case-insensitive) against title + description + source labels */
  pattern: RegExp;
}

export const CATEGORIES: CategoryDef[] = [
  {
    slug: "ai",
    zh: "AI 与大模型",
    en: "AI & LLM",
    color: "#F2512E",
    pattern:
      /\b(ai|a\.i\.|artificial intelligence|machine learning|deep learning|ml|llm|llms|gpt|chatgpt|genai|generative|agentic|ai agents?|agents?|computer vision|nlp|rag|prompt|prompting|fine-?tuning|lora|voice ai|voice skills|multimodal|copilot|vibe coding|autonomous)\b|人工智能|大模型|机器学习|深度学习|智能体|生成式|多模态|算法模型|文生图|语音/i,
  },
  {
    slug: "web3",
    zh: "Web3 与区块链",
    en: "Web3 & Blockchain",
    color: "#6E56CF",
    pattern:
      /\b(web3|blockchain|blockchains|crypto|cryptocurrency|ethereum|solana|polygon|defi|nft|nfts|dao|onchain|on-chain|smart contracts?|bitcoin|stablecoin|rollup|l2|zk|zero knowledge|wallet|dapp|web3 x|token|tokenomics|stellar|chain)\b|区块链|公链|链上|智能合约|以太坊|加密|钱包/i,
  },
  {
    slug: "fintech",
    zh: "金融科技",
    en: "Fintech",
    color: "#1E9E6A",
    pattern:
      /\b(fintech|fin-?tech|finance|financial|banking|payments?|banking|trading|quant|insurtech|regtech|wealth|accounting|invoice|treasury|perps|payments? api|crypto trading)\b|金融|支付|量化|银行|保险科技|财税/i,
  },
  {
    slug: "health",
    zh: "医疗健康",
    en: "Health & Biotech",
    color: "#0E9AA7",
    pattern:
      /\b(health|healthcare|healthtech|medical|medicine|biotech|bio-?tech|longevity|mental health|wellness|wellbeing|clinical|therapeutics|genomics|drug discovery|covid|pharma|fitness|nursing)\b|医疗|健康|生物|医药|康养|养老|慢病/i,
  },
  {
    slug: "gaming",
    zh: "游戏与娱乐",
    en: "Gaming & Entertainment",
    color: "#D4960A",
    pattern:
      /\b(game|games|gaming|gamedev|game jam|esports|e-sports|game development|vr|ar|xr|metaverse|immersive|esport|game jam|gamejam|pixel|unity|unreal|godot|roblox)\b|游戏|电竞|元宇宙|虚拟现实|二次元|互动娱乐/i,
  },
  {
    slug: "education",
    zh: "教育",
    en: "Education",
    color: "#3B82F6",
    pattern:
      /\b(education|edtech|ed-?tech|e-?learning|learning|student|students|teaching|tutoring|curriculum|literacy|campus|university hack|school)\b|教育|学习|校园|教学|学生|高校|课堂|培训/i,
  },
  {
    slug: "devtools",
    zh: "开发者工具",
    en: "DevTools & Cloud",
    color: "#475569",
    pattern:
      /\b(devtools|dev tool|developer tools?|devops|api|apis|sdk|open[- ]source|serverless|database|databases|cloud|kubernetes|docker|infrastructure|observability|low-?code|no-?code|vibe coding|coding agent|ide|cli|backend|frontend|web dev|databases|robotic process automation|rpa|mobile|e-commerce|ecommerce|retail)\b|开发工具|开源|云原生|低代码|编程工具|效率工具|电商/i,
  },
  {
    slug: "social",
    zh: "社会与可持续",
    en: "Social Good & Climate",
    color: "#65A30D",
    pattern:
      /\b(social good|social impact|sustainability|sustainable|climate|green ?tech|environment|environmental|civic|nonprofit|non-profit|accessibility|inclusive|inclusion|humanitarian|conservation|clean energy|renewable|food security)\b|公益|可持续|环保|气候|碳中和|乡村振兴|无障碍|社会创新|绿色|低碳/i,
  },
  {
    slug: "enterprise",
    zh: "企业与效率",
    en: "Enterprise & Productivity",
    color: "#8A7A6B",
    pattern:
      /\b(enterprise|productivity|saas|b2b|business|workflow|automation|collaboration|crm|erp|hr|recruiting|marketing|sales|operations|communication|lifehacks|small business|supply chain)\b|企业|办公|协同|营销|职场|生产力|工作流|商业/i,
  },
  {
    slug: "data",
    zh: "数据科学",
    en: "Data & Analytics",
    color: "#A855F7",
    pattern:
      /\b(data science|data analytics|analytics|big data|data engineering|kaggle|data mining|visuali[sz]ation|sql|data lake|etl|statistics|quantum)\b|数据科学|数据分析|大数据|数据可视化/i,
  },
  {
    slug: "security",
    zh: "网络安全",
    en: "Cybersecurity",
    color: "#DC2626",
    pattern:
      /\b(cybersecurity|cyber ?security|security|infosec|privacy|zero trust|pentest|penetration|ctf|vulnerability|malware|encryption|fraud)\b|网络安全|信息安全|隐私|安全攻防/i,
  },
  {
    slug: "hardware",
    zh: "硬件与机器人",
    en: "Hardware & Robotics",
    color: "#92400E",
    pattern:
      /\b(hardware|iot|internet of things|robotics?|robots?|embedded|firmware|drone|drones|3d printing|arduino|raspberry pi|fpga|wearables?|sensors?|chip|semiconductor|automotive|ev)\b|硬件|机器人|嵌入式|无人机|物联网|智能硬件|具身智能/i,
  },
  {
    slug: "design",
    zh: "设计与创意",
    en: "Design & Creative",
    color: "#DB2777",
    pattern:
      /\b(design|designers|ux|ui|ux\/ui|creative|creativity|art|arts|music|film|video|content creation|storytelling|animation|illustration|branding|no-?code design)\b|设计|创意|艺术|内容创作|音乐|视觉|绘画/i,
  },
];

export const CATEGORY_BY_SLUG: Record<string, CategoryDef> = Object.fromEntries(
  CATEGORIES.map((c) => [c.slug, c]),
);

/**
 * Map labels that come straight from source taxonomies (Devpost themes, MLH focus
 * areas, DoraHacks tags...) onto our categories. Returns null when the label is a
 * flag ("Beginner Friendly", "Open Ended") rather than a domain.
 */
const SOURCE_LABEL_MAP: Record<string, string | null> = {
  "machine learning/ai": "ai",
  "voice skills": "ai",
  "blockchain": "web3",
  "fintech": "fintech",
  "fin-tech": "fintech",
  "health": "health",
  "healthcare": "health",
  "covid-19": "health",
  "gaming": "gaming",
  "ar/vr": "gaming",
  "music/art": "design",
  "design": "design",
  "education": "education",
  "devops": "devtools",
  "databases": "devtools",
  "serverless": "devtools",
  "web": "devtools",
  "low/no code": "devtools",
  "mobile": "devtools",
  "e-commerce/retail": "devtools",
  "robotic process automation": "enterprise",
  "enterprise": "enterprise",
  "productivity": "enterprise",
  "communication": "enterprise",
  "social good": "social",
  "lifehacks": "social",
  "cybersecurity": "security",
  "iot": "hardware",
  "robotics": "hardware",
  "hardware": "hardware",
  "quantum": "data",
  "beginner friendly": null,
  "open ended": null,
  "beginner": null,
  "diversity": null,
  "ai": "ai",
  "agents": "ai",
  "computer vision": "ai",
  "fine-tuning": "ai",
  "lora": "ai",
  "computer use": "ai",
  "defi": "web3",
  "nft": "web3",
  "dao": "web3",
  "solana": "web3",
  "ethereum": "web3",
  "polygon": "web3",
  "stellar": "web3",
  "bitcoin": "web3",
  "depin": "web3",
  "gamefi": "web3",
  "crypto": "web3",
  "healthcare/biotech": "health",
  "fintech/defi": "fintech",
  "web3/blockchain": "web3",
};

export function categoryFromSourceLabel(label: string): string | null {
  const key = label.trim().toLowerCase();
  if (key in SOURCE_LABEL_MAP) return SOURCE_LABEL_MAP[key];
  for (const c of CATEGORIES) {
    if (new RegExp(`^${escapeRegex(key)}$`, "i").test(c.slug)) return c.slug;
  }
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Classify free text into zero or more categories.
 * `sourceLabels` (optional) are labels from the source taxonomy that get priority.
 */
export function classifyCategories(
  text: string,
  sourceLabels: string[] = [],
): string[] {
  const found = new Set<string>();
  for (const label of sourceLabels) {
    const slug = categoryFromSourceLabel(label);
    if (slug) found.add(slug);
  }
  for (const c of CATEGORIES) {
    if (found.has(c.slug)) continue;
    c.pattern.lastIndex = 0;
    if (c.pattern.test(text)) found.add(c.slug);
  }
  return [...found];
}

export function categoryLabel(slug: string): { zh: string; en: string; color: string } {
  const c = CATEGORY_BY_SLUG[slug];
  if (!c) return { zh: slug, en: slug, color: "#64748B" };
  return { zh: c.zh, en: c.en, color: c.color };
}

/** Labels that describe who may join (source-agnostic controlled values). */
export type EligibilityKey = "students" | "high_school" | "professionals" | "diversity" | "open";

export const ELIGIBILITY_LABELS: Record<EligibilityKey, { zh: string; en: string }> = {
  students: { zh: "在校学生", en: "Students" },
  high_school: { zh: "高中生", en: "High school" },
  professionals: { zh: "职场人士", en: "Professionals" },
  diversity: { zh: "多元友好", en: "Diversity-focused" },
  open: { zh: "不限身份", en: "Open to all" },
};

export const PAID_LABELS = {
  free: { zh: "免费", en: "Free" },
  paid: { zh: "收费", en: "Paid" },
};

export const STATUS_LABELS: Record<Status, { zh: string; en: string }> = {
  upcoming: { zh: "即将开放", en: "Upcoming" },
  open: { zh: "报名中", en: "Open" },
  closing_soon: { zh: "即将截止", en: "Closing soon" },
  ongoing: { zh: "进行中", en: "Ongoing" },
  closed: { zh: "报名已截止", en: "Registration closed" },
  ended: { zh: "已结束", en: "Ended" },
  unknown: { zh: "时间待定", en: "TBA" },
};

export const MODE_LABELS: Record<Mode, { zh: string; en: string }> = {
  online: { zh: "线上", en: "Online" },
  offline: { zh: "线下", en: "In person" },
  hybrid: { zh: "线上 + 线下", en: "Hybrid" },
  unknown: { zh: "未说明", en: "TBA" },
};

export const SOURCE_KIND_LABELS: Record<string, string> = {
  devpost: "Devpost",
  dorahacks: "DoraHacks",
  mlh: "MLH",
  devfolio: "Devfolio",
  unstop: "Unstop",
  hackertrip: "HackerTrip",
  hackathonweekly: "HackathonWeekly",
};

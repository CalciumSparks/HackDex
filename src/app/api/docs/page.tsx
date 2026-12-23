import type { Metadata } from "next";
import Link from "next/link";
import { siteBaseUrl } from "@/lib/subscriptions";
import { CATEGORIES } from "@/lib/taxonomy";
import { RATE_TIERS } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Open API 与 MCP Server · HackDex",
  description:
    "HackDex 开放 API v1 文档：搜索黑客松、截止提醒 feed、赛事详情、API Key 管理；支持 X-API-Key、CORS、速率限制、OpenAPI 3.1 描述与 MCP Server（供 AI 助手直接查询）。",
  alternates: { canonical: "/api/docs" },
};

const RATE_ROWS: { tier: string; who: string; perMinute: number; perDay: number }[] = [
  { tier: "anonymous", who: "不携带 Key（按客户端 IP 计）", perMinute: RATE_TIERS.anonymous.perMinute, perDay: RATE_TIERS.anonymous.perDay },
  { tier: "free", who: "免费 Key（POST /api/v1/keys 自助申请）", perMinute: RATE_TIERS.free.perMinute, perDay: RATE_TIERS.free.perDay },
  { tier: "partner", who: "合作方 Key（人工开通）", perMinute: RATE_TIERS.partner.perMinute, perDay: RATE_TIERS.partner.perDay },
];

const ERROR_ROWS: { status: string; code: string; meaning: string }[] = [
  { status: "200 / 201", code: "—", meaning: "成功。201 仅用于创建 API Key。" },
  { status: "301", code: "merged", meaning: "该 slug 已被合并到另一场赛事；响应体含 merged_into 与 detail_url，Location 头指向新地址。" },
  { status: "400", code: "invalid_json", meaning: "请求体不是合法 JSON，或不是对象。" },
  { status: "401", code: "unauthorized", meaning: "需要有效 X-API-Key（或 Authorization: Bearer），但未提供 / 已撤销 / 无效。" },
  { status: "404", code: "not_found", meaning: "slug / Key id 不存在，或不属于当前 Key。" },
  { status: "413", code: "payload_too_large", meaning: "请求体超过 4 KB。" },
  { status: "429", code: "rate_limited", meaning: "超过速率限制。响应体带 retry_after_seconds，响应头带 Retry-After。" },
  { status: "503", code: "service_unavailable", meaning: "数据库或服务暂时不可用，请稍后重试。" },
];

const EVENT_FILTER_PARAMS: { name: string; desc: string }[] = [
  { name: "q", desc: "全文检索关键词，支持中文（按二元组切分）与英文前缀匹配。" },
  { name: "category", desc: `赛道 slug，逗号分隔：${CATEGORIES.map((c) => c.slug).join(", ")}。` },
  { name: "mode", desc: "参与形式，逗号分隔：online / offline / hybrid / unknown。" },
  { name: "status", desc: "状态，逗号分隔：open / closing_soon / upcoming / ongoing / ended。" },
  { name: "scope", desc: "live（默认，排除已结束 / 报名已截止）、all、ended。" },
  { name: "continent", desc: "大洲，逗号分隔；online 匹配纯线上赛事。" },
  { name: "country", desc: "ISO 国家码，逗号分隔，如 CN,US,IN。" },
  { name: "city", desc: "城市名，逗号分隔，如 上海,北京。" },
  { name: "elig", desc: "参赛资格，逗号分隔：students / professionals / open / high_school / diversity。" },
  { name: "prize", desc: "最低奖金池（折合人民币，元）。prize=0 表示「有现金奖金」。" },
  { name: "closing", desc: "报名截止在 N 天内。" },
  { name: "from / to", desc: "开始日期范围，YYYY-MM-DD。" },
  { name: "free", desc: "free=1：仅免费赛事。" },
  { name: "fee", desc: "报名费筛选：free（免费）/ paid（需报名费）/ amount（已知金额的付费赛事）。" },
  { name: "source", desc: "来源 id，逗号分隔，如 devpost,mlh,dorahacks。" },
  { name: "sort", desc: "relevance（默认）/ deadline / soon / prize / newest / quality。" },
  { name: "page / page_size", desc: "页码（默认 1）与每页条数（默认 24，最大 100；page_size 也可写作 size）。" },
];

const MCP_TOOLS: { name: string; desc: string }[] = [
  { name: "search_hackathons", desc: "按关键词、赛道、形式、城市、国家、报名费、奖金、截止天数检索；返回标题、日期、截止时间、奖金、报名费、来源与详情链接（最多 50 条）。" },
  { name: "get_hackathon", desc: "按 slug 获取单场赛事的完整档案：简介、日期、资格、报名费、奖金、官方 / 报名链接、逐来源记录与字段溯源。" },
  { name: "closing_soon", desc: "未来 N 天内截止的可报名赛事，按截止时间升序。" },
  { name: "list_sources", desc: "数据源注册表：id、名称、可信度权重、最近抓取状态与当前收录数。" },
  { name: "stats", desc: "索引概览：在库赛事数、可报名数、7 天内截止数、热门赛道 / 城市 / 国家。" },
];

function CodeBlock({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 overflow-hidden rounded-card border border-ink bg-ink text-white">
      {title ? <div className="border-b border-white/10 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-white/50">{title}</div> : null}
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[12px] leading-relaxed text-white/90">{children}</pre>
    </div>
  );
}

function SectionHeading({ kicker, title, id }: { kicker: string; title: string; id?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-accent">{kicker}</div>
        <h2 id={id} className="mt-1 text-[20px] font-bold tracking-[-0.015em]">
          {title}
        </h2>
      </div>
    </div>
  );
}

export default function ApiDocsPage() {
  const base = siteBaseUrl();
  const curlSearch = `curl -s "${base}/api/v1/events?q=agent&category=ai&mode=online&closing=14&sort=deadline&page_size=5"`;
  const curlKey = `curl -s -X POST "${base}/api/v1/keys" \\
  -H "Content-Type: application/json" \\
  -d '{"label":"my-agent","email":"you@example.com"}'`;
  const curlAuth = `curl -s "${base}/api/v1/events?category=ai&fee=free" \\
  -H "X-API-Key: hd_live_…"`;
  const curlClosing = `curl -s "${base}/api/v1/hackathons/closing?days=7&category=ai&mode=online&limit=20"`;
  const curlDetail = `curl -s "${base}/api/v1/events/visionpsy-build-agents-that-see"`;
  const fetchJs = `const res = await fetch("${base}/api/v1/events?category=ai&fee=free&sort=deadline&page_size=10", {
  headers: { "X-API-Key": process.env.HACKDEX_API_KEY ?? "" },
});
if (!res.ok) throw new Error(\`HackDex API \${res.status}\`);
const data = await res.json();
for (const ev of data.items) {
  console.log(ev.title, ev.reg_deadline, ev.fee?.cost ?? "unknown", ev.url);
}
// 响应头里可读取额度：X-RateLimit-Remaining / X-RateLimit-Reset / X-RateLimit-Tier`;
  const mcpJson = `{
  "mcpServers": {
    "hackdex": {
      "command": "npx",
      "args": ["tsx", "src/mcp/server.ts", "--db", "./data/hackdex.db"]
    }
  }
}`;

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 sm:px-6">
      <header className="border-b border-line pb-7 pt-9">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Developers · 开放 API v1</div>
        <h1 className="mt-2 max-w-3xl text-[28px] font-bold leading-[1.15] tracking-[-0.03em] sm:text-[38px]">
          把 HackDex 的黑客松索引<span className="text-accent">接进你的产品与 AI 助手</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-muted">
          多源采集、跨源去重、状态实时推导——同一份数据既提供 REST JSON API（带 CORS、缓存与分档速率限制），也提供 MCP Server 让 Claude / Cursor 等 AI 助手直接检索。
          匿名即可调用（每分钟 60 次）；申请免费 Key 可提升到每分钟 120 次、每天 5,000 次。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <a
            href={`${base}/api/v1/openapi.json`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
          >
            OpenAPI 3.1 描述
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </a>
          <Link
            href="/feeds"
            className="inline-flex h-9 items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-ink"
          >
            订阅源 · RSS / Atom / ICS / JSON Feed
          </Link>
          <a
            href={`${base}/api/v1/events?q=agent&page_size=3`}
            className="inline-flex h-9 items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-ink"
            target="_blank"
            rel="noreferrer"
          >
            试一试：/api/v1/events?q=agent ↗
          </a>
        </div>
        <p className="mt-3 font-mono text-[11.5px] text-faint">
          Base URL <span className="text-muted">{base}/api/v1</span> · 版本 <span className="text-muted">1.0</span> · 数据许可 <span className="text-muted">MIT</span>
        </p>
      </header>

      {/* Quick start */}
      <section className="mt-8" aria-labelledby="quickstart">
        <SectionHeading kicker="Quick start · 三步接入" title="先用起来，再看细节" id="quickstart" />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-card border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-ink font-mono text-[11px] font-bold text-white">1</span>
              <h3 className="text-[15px] font-bold">直接调用（匿名）</h3>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">无需注册。每个 IP 每分钟 60 次、每天 1,000 次。响应带 CORS，浏览器可直接 fetch。</p>
            <CodeBlock title="curl">{curlSearch}</CodeBlock>
          </div>
          <div className="rounded-card border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-ink font-mono text-[11px] font-bold text-white">2</span>
              <h3 className="text-[15px] font-bold">申请免费 Key 提额</h3>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              每个 IP 每小时最多创建 5 个 Key。返回的 <code className="font-mono text-[12px]">hd_live_…</code> 只显示这一次，请立即保存——服务端只存 SHA-256 哈希。
            </p>
            <CodeBlock title="create key">{curlKey}</CodeBlock>
          </div>
          <div className="rounded-card border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-ink font-mono text-[11px] font-bold text-white">3</span>
              <h3 className="text-[15px] font-bold">带上 X-API-Key 调用</h3>
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              通过请求头 <code className="font-mono text-[12px]">X-API-Key</code> 传入（也接受 <code className="font-mono text-[12px]">Authorization: Bearer &lt;key&gt;</code>）。无效或已撤销的 Key 会按匿名额度处理。
            </p>
            <CodeBlock title="curl">{curlAuth}</CodeBlock>
          </div>
          <div className="rounded-card border border-line bg-surface p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-ink font-mono text-[11px] font-bold text-white">JS</span>
              <h3 className="text-[15px] font-bold">JavaScript / TypeScript fetch</h3>
            </div>
            <CodeBlock title="fetch">{fetchJs}</CodeBlock>
          </div>
        </div>
      </section>

      {/* Endpoints */}
      <section className="mt-10" aria-labelledby="endpoints">
        <SectionHeading kicker="Endpoints · 接口列表" title="四个端点 + 订阅源" id="endpoints" />

        <div className="mt-4 space-y-4">
          {/* /api/v1/events */}
          <article className="rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-green">GET</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/events</code>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              搜索 / 筛选赛事，与站内搜索拥有相同的筛选能力。默认只返回可报名 / 进行中的 live 赛事。返回分页信封{" "}
              <code className="font-mono text-[12px]">{"{ api_version, query, total, pages, page, page_size, took_ms, generated_at, items }"}</code>
              ，每条 item 含日期、截止、奖金、报名费（<code className="font-mono text-[12px]">fee</code> 对象）、赛道、资格、来源列表与站内{" "}
              <code className="font-mono text-[12px]">url</code>。
            </p>
            <div className="mt-3 overflow-hidden rounded-xl border border-line">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-[12.5px]">
                  <thead>
                    <tr className="border-b border-line bg-paper/70 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      <th className="px-3.5 py-2 font-medium">参数</th>
                      <th className="px-3.5 py-2 font-medium">说明</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {EVENT_FILTER_PARAMS.map((p) => (
                      <tr key={p.name} className="align-top">
                        <td className="whitespace-nowrap px-3.5 py-2 font-mono text-[11.5px] font-medium text-ink">{p.name}</td>
                        <td className="px-3.5 py-2 leading-relaxed text-muted">{p.desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <CodeBlock title="example">{curlSearch}</CodeBlock>
          </article>

          {/* /api/v1/events/{slug} */}
          <article className="rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-green">GET</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/events/{"{slug}"}</code>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              单场赛事完整档案：合并后的规范字段、每个来源的原始记录（<code className="font-mono text-[12px]">source_records[]</code>）、字段级来源与置信度（
              <code className="font-mono text-[12px]">field_sources</code> / <code className="font-mono text-[12px]">field_confidence</code>）、报名费明细（免费 / 金额 / 币种 / 折合人民币 / 是否按队收取 / 原文证据）以及最近 5 条变更记录（
              <code className="font-mono text-[12px]">changes[]</code>）。未知 slug 返回 404；已合并的 slug 返回 301 指向规范 slug。
            </p>
            <CodeBlock title="example">{curlDetail}</CodeBlock>
          </article>

          {/* /api/v1/hackathons/closing */}
          <article className="rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-green">GET</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/hackathons/closing</code>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              「即将截止」feed：截止时间（<code className="font-mono text-[12px]">reg_deadline</code>，缺省时为 <code className="font-mono text-[12px]">start_date</code> 当日 23:59:59 UTC）落在未来 N 天内的可报名赛事，按截止时间升序。返回{" "}
              <code className="font-mono text-[12px]">{"{ api_version, generated_at, days, filters, total, returned, items }"}</code>。
            </p>
            <div className="mt-3 grid gap-x-6 gap-y-1 text-[12.5px] sm:grid-cols-2">
              <div><code className="font-mono text-[12px] text-ink">days</code> <span className="text-muted">截止窗口天数，默认 14，最大 90</span></div>
              <div><code className="font-mono text-[12px] text-ink">limit</code> <span className="text-muted">返回条数，默认 50，最大 200</span></div>
              <div><code className="font-mono text-[12px] text-ink">category</code> <span className="text-muted">赛道 slug，逗号分隔</span></div>
              <div><code className="font-mono text-[12px] text-ink">mode</code> <span className="text-muted">online / offline / hybrid，逗号分隔</span></div>
            </div>
            <CodeBlock title="example">{curlClosing}</CodeBlock>
          </article>

          {/* /api/v1/keys */}
          <article className="rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-blue-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-blue">POST</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/keys</code>
              <span className="text-[12px] text-faint">创建免费 Key</span>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              请求体 <code className="font-mono text-[12px]">{"{ \"label\"?: string, \"email\"?: string }"}</code>（均可选）。返回{" "}
              <code className="font-mono text-[12px]">{"{ ok: true, key: \"hd_live_…\", prefix, tier: \"free\", limits: { per_minute, per_day }, note }"}</code>。每个 IP 每小时最多 5 个。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-green">GET</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/keys</code>
              <span className="text-[12px] text-faint">需要 X-API-Key · 列出自己 Key 的元数据（不含密钥）</span>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              返回同邮箱下的所有 Key（含已撤销），字段：<code className="font-mono text-[12px]">id, prefix, label, tier, created_at, last_used_at, revoked_at, current</code>。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-accent">DELETE</span>
              <code className="font-mono text-[14px] font-semibold">/api/v1/keys/{"{id}"}</code>
              <span className="text-[12px] text-faint">需要 X-API-Key · 立即撤销</span>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              可撤销当前调用的 Key，或同一邮箱下的其他 Key；撤销立即生效、不可恢复。对不属于自己的 id 返回 404（不泄露是否存在）。
            </p>
          </article>

          {/* feeds */}
          <article className="rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-green-soft px-2.5 py-0.5 font-mono text-[11px] font-bold text-green">GET</span>
              <code className="font-mono text-[14px] font-semibold">/api/feeds/{"{rss|atom|ics|json}"}</code>
              <span className="text-[12px] text-faint">整份结果集（不分页，上限 300 条）</span>
            </div>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              接受与 <code className="font-mono text-[12px]">/api/v1/events</code> 相同的筛选参数（不含 page / size）。另有{" "}
              <code className="font-mono text-[12px]">/api/feeds/changes</code>（近 30 天字段变更 RSS）与{" "}
              <code className="font-mono text-[12px]">/api/feeds/saved/{"{token}"}/{"{kind}"}</code>（保存的筛选）。完整说明见{" "}
              <Link href="/feeds" className="font-medium text-accent hover:underline">
                /feeds
              </Link>{" "}
              页面。
            </p>
          </article>
        </div>
      </section>

      {/* Rate limits */}
      <section className="mt-10" aria-labelledby="rate-limits">
        <SectionHeading kicker="Rate limits · 速率限制" title="分档额度与响应头" id="rate-limits" />
        <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line bg-paper/70 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                  <th className="px-4 py-2.5 font-medium">档位</th>
                  <th className="px-4 py-2.5 font-medium">适用对象</th>
                  <th className="px-4 py-2.5 font-medium">每分钟</th>
                  <th className="px-4 py-2.5 font-medium">每天（UTC）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {RATE_ROWS.map((r) => (
                  <tr key={r.tier}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[12px] font-semibold text-ink">{r.tier}</td>
                    <td className="px-4 py-3 text-muted">{r.who}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[12px]">{r.perMinute}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[12px]">{r.perDay.toLocaleString("en-US")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-card border border-line bg-surface p-5">
            <h3 className="text-[14.5px] font-bold">响应头</h3>
            <ul className="mt-2 space-y-1.5 text-[13px] text-muted">
              <li><code className="font-mono text-[12px] text-ink">X-RateLimit-Limit</code> 最紧窗口（分钟或天）的上限</li>
              <li><code className="font-mono text-[12px] text-ink">X-RateLimit-Remaining</code> 两个窗口中剩余更少的值</li>
              <li><code className="font-mono text-[12px] text-ink">X-RateLimit-Reset</code> 额度重置时间（ISO 8601）</li>
              <li><code className="font-mono text-[12px] text-ink">X-RateLimit-Policy</code> 形如 <code className="font-mono text-[11.5px]">anonymous; 60/min; 1000/day</code></li>
              <li><code className="font-mono text-[12px] text-ink">X-RateLimit-Tier</code> anonymous / free / partner</li>
            </ul>
          </div>
          <div className="rounded-card border border-line bg-surface p-5">
            <h3 className="text-[14.5px] font-bold">超限时（429）</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              响应体 <code className="font-mono text-[12px]">{"{ \"error\": \"rate_limited\", \"retry_after_seconds\": <n> }"}</code>，并带 <code className="font-mono text-[12px]">Retry-After</code> 响应头。
              分钟窗口为进程内固定窗口；天窗口持久化在 SQLite 的 <code className="font-mono text-[12px]">api_usage_daily</code> 表，重启不丢。
            </p>
          </div>
        </div>
      </section>

      {/* MCP */}
      <section className="mt-10" aria-labelledby="mcp">
        <SectionHeading kicker="MCP Server · AI 助手直连" title="让 Claude / Cursor 直接查黑客松" id="mcp" />
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.05fr_1fr]">
          <div className="rounded-card border border-line bg-surface p-5">
            <p className="text-[13.5px] leading-relaxed text-muted">
              MCP Server 通过 stdio 运行，直接读取本地 SQLite 索引（与网站同一套检索引擎），不依赖 Next.js 进程。仅向 stdout 输出协议消息，日志走 stderr。
              数据库路径可用 <code className="font-mono text-[12px]">--db &lt;path&gt;</code> 参数或环境变量 <code className="font-mono text-[12px]">HACKDEX_DB</code> 指定，默认{" "}
              <code className="font-mono text-[12px]">./data/hackdex.db</code>。
            </p>
            <div className="mt-4 space-y-2">
              {MCP_TOOLS.map((t) => (
                <div key={t.name} className="rounded-xl border border-line bg-paper/60 px-3.5 py-2.5">
                  <code className="font-mono text-[12px] font-semibold text-ink">{t.name}</code>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{t.desc}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 font-mono text-[11.5px] text-faint">
              本地运行：<span className="text-muted">npx tsx src/mcp/server.ts --db ./data/hackdex.db</span>（或 <span className="text-muted">npm run mcp</span>）
            </p>
          </div>
          <div>
            <CodeBlock title="mcp client config (claude desktop / cursor)">{mcpJson}</CodeBlock>
            <p className="mt-2 text-[12.5px] leading-relaxed text-faint">
              把 <code className="font-mono text-[11.5px]">cwd</code> 指向 HackDex 仓库根目录（或把 args 里的路径换成绝对路径）。更多说明见仓库{" "}
              <code className="font-mono text-[11.5px]">src/mcp/README.md</code>。
            </p>
          </div>
        </div>
      </section>

      {/* Errors */}
      <section className="mt-10" aria-labelledby="errors">
        <SectionHeading kicker="Errors · 错误码" title="状态码与错误体" id="errors" />
        <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line bg-paper/70 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                  <th className="px-4 py-2.5 font-medium">HTTP</th>
                  <th className="px-4 py-2.5 font-medium">error</th>
                  <th className="px-4 py-2.5 font-medium">含义</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {ERROR_ROWS.map((r) => (
                  <tr key={r.status + r.code} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-ink">{r.status}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] text-muted">{r.code}</td>
                    <td className="px-4 py-2.5 leading-relaxed text-muted">{r.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
          所有错误响应均为 JSON：<code className="font-mono text-[11.5px]">{"{ \"error\": \"<code>\" }"}</code>，且带 <code className="font-mono text-[11.5px]">Access-Control-Allow-Origin: *</code>。
        </p>
      </section>

      {/* Caching / CORS / license */}
      <section className="mt-10 rounded-card bg-ink px-5 py-6 text-white sm:px-7">
        <h2 className="text-[19px] font-bold">缓存、CORS 与许可</h2>
        <div className="mt-3 grid gap-5 text-[13px] leading-relaxed text-white/70 sm:grid-cols-2">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/40">Caching</div>
            <p className="mt-1">
              列表 / 详情 / 截止 feed 返回 <code className="font-mono text-[11.5px] text-white/90">Cache-Control: public, max-age=60, s-maxage=120</code>；OpenAPI 描述缓存 1 小时；Key 创建与撤销为{" "}
              <code className="font-mono text-[11.5px] text-white/90">no-store</code>。赛事状态在每次查询时实时推导，缓存窗口内不会返回已过期的「报名中」。
            </p>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/40">CORS</div>
            <p className="mt-1">
              <code className="font-mono text-[11.5px] text-white/90">Access-Control-Allow-Origin: *</code>，允许请求头 <code className="font-mono text-[11.5px] text-white/90">X-API-Key, Content-Type, Authorization</code>，并暴露{" "}
              <code className="font-mono text-[11.5px] text-white/90">X-RateLimit-*</code> 响应头，浏览器可直接调用（含 OPTIONS 预检）。
            </p>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/40">License &amp; attribution</div>
            <p className="mt-1">
              HackDex 代码与开放数据以 <a className="text-white underline" href="https://opensource.org/licenses/MIT" target="_blank" rel="noreferrer">MIT</a> 许可发布。使用数据时请注明来源「HackDex」并链接到每条赛事的{" "}
              <code className="font-mono text-[11.5px] text-white/90">url</code>（<code className="font-mono text-[11.5px] text-white/90">/events/&#123;slug&#125;</code>）；赛事信息以主办方官方页面为准，奖金与报名费请二次核对。
            </p>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/40">Machine-readable</div>
            <p className="mt-1">
              OpenAPI 3.1：<a className="text-white underline" href={`${base}/api/v1/openapi.json`}>{base}/api/v1/openapi.json</a>
              <br />
              订阅源：<Link className="text-white underline" href="/feeds">/feeds</Link> · 数据源与核验：<Link className="text-white underline" href="/sources">/sources</Link>
              <br />
              旧版接口 <code className="font-mono text-[11.5px] text-white/90">/api/events</code> 继续可用，新接入请使用 <code className="font-mono text-[11.5px] text-white/90">/api/v1/*</code>。
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

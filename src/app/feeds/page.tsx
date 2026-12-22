import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { searchEvents, parseSearchParams } from "@/lib/search";
import { siteBaseUrl } from "@/lib/subscriptions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "订阅源 · RSS / Atom / ICS / JSON",
  description:
    "把 HackDex 的黑客松筛选变成可以订阅的 RSS、Atom、iCalendar（ICS）和 JSON Feed：全部可报名、7 天内截止、AI 大模型、线上、线下、Web3，也可以为任意筛选生成专属订阅链接。",
  alternates: {
    canonical: "/feeds",
    types: {
      "application/rss+xml": [{ url: "/api/feeds/rss", title: "HackDex · 全部可报名" }],
      "application/atom+xml": [{ url: "/api/feeds/atom", title: "HackDex · 全部可报名 (Atom)" }],
      "application/feed+json": [{ url: "/api/feeds/json", title: "HackDex · 全部可报名 (JSON Feed)" }],
    },
  },
};

interface PresetFeed {
  key: string;
  title: string;
  hint: string;
  /** Query string on the search page (without leading "?") and on /api/feeds/:kind. */
  query: string;
  accent?: boolean;
}

const PRESETS: PresetFeed[] = [
  { key: "all", title: "全部可报名", hint: "正在报名 / 进行中的全部赛事，最近截止的排在前面", query: "", accent: true },
  { key: "closing7", title: "7 天内截止", hint: "即将截止的赛事，按报名截止时间升序", query: "closing=7&sort=deadline" },
  { key: "ai", title: "AI 与大模型", hint: "AI / LLM / 智能体方向的赛道", query: "category=ai&sort=deadline" },
  { key: "online", title: "线上", hint: "线上可参加，不限地点", query: "mode=online&sort=deadline" },
  { key: "offline", title: "线下", hint: "线下 / 混合形式，需到场参加", query: "mode=offline&sort=deadline" },
  { key: "web3", title: "Web3 与区块链", hint: "Web3 / 公链 / DeFi 方向", query: "category=web3&sort=deadline" },
];

function feedUrl(base: string, kind: string, query: string): string {
  return `${base}/api/feeds/${kind}${query ? `?${query}` : ""}`;
}

function searchHref(query: string): string {
  return query ? `/?${query}` : "/";
}

const CLIENT_NOTES: { title: string; body: React.ReactNode }[] = [
  {
    title: "RSS / Atom 阅读器",
    body: (
      <>
        在 Feedly、Inoreader、NetNewsWire、FreshRSS、Folio 等客户端里选择「添加订阅源」，直接粘贴下面任意一条 <span className="font-mono text-[12px]">/rss</span> 或{" "}
        <span className="font-mono text-[12px]">/atom</span> 链接即可。每条赛事的标题会链接回 HackDex 详情页，来源、核验时间与原始官网入口都在那里。
      </>
    ),
  },
  {
    title: "飞书 / Slack / Discord / 企业微信",
    body: (
      <>
        多数群机器人支持「RSS 订阅」能力：在机器人里添加自定义 RSS 源，粘贴 <span className="font-mono text-[12px]">/rss</span> 链接并设定抓取频率（建议 ≥ 1 小时，HackDex 每 6 小时更新一次数据）。也可以把{" "}
        <span className="font-mono text-[12px]">/json</span> 链接交给 n8n / Zapier / 自写定时任务做更精细的推送。
      </>
    ),
  },
  {
    title: "日历应用（ICS）",
    body: (
      <>
        在 Apple 日历（文件 → 新建日历订阅）、Outlook（添加日历 → 从 Internet 订阅）、Google 日历（其他日历 → 通过网址添加）里粘贴{" "}
        <span className="font-mono text-[12px]">/ics</span> 链接。只有开始日期（或起止均为日期）的赛事会显示为全天事件；带精确开始时刻的赛事按 UTC 时间写入。标题、截止时间、奖金与报名链接都在事件备注里。
      </>
    ),
  },
  {
    title: "任意自定义筛选",
    body: (
      <>
        在{" "}
        <Link href="/" className="font-medium text-accent hover:underline">
          搜索页
        </Link>{" "}
        任意组合赛道、城市、形式、奖金、报名费、截止窗口等条件后，点击工具栏的「订阅更新」，即可拿到该筛选专属的 RSS / ICS / JSON / Atom 链接。「取消订阅」后链接立即失效。也可以把{" "}
        <span className="font-mono text-[12px]">/api/feeds/rss?category=ai&amp;closing=7&amp;sort=deadline</span> 里的查询参数换成任意搜索条件直接使用。
      </>
    ),
  },
];

export default async function FeedsPage() {
  const base = siteBaseUrl();
  const db = getDb();

  // Live counts for the six presets so the page always matches the index.
  const counts = Object.fromEntries(
    PRESETS.map((p) => {
      const q = parseSearchParams(queryToRecord(p.query));
      q.pageSize = 6;
      return [p.key, searchEvents(db, q).total];
    }),
  ) as Record<string, number>;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      <header className="border-b border-line pb-7 pt-9">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Feeds · 订阅源</div>
        <h1 className="mt-2 max-w-3xl text-[28px] font-bold leading-[1.15] tracking-[-0.03em] sm:text-[38px]">
          把黑客松装进你的<span className="text-accent">阅读器与日历</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[14.5px] leading-relaxed text-muted">
          HackDex 的每个筛选都是一个可订阅的数据源：RSS 2.0、Atom 1.0、iCalendar（.ics）与 JSON Feed 1.1。无需注册——下面六条精选订阅源开箱即用，也可以回到搜索页为任意筛选生成专属链接。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent"
          >
            去搜索页挑选筛选
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
          <a
            href={`${base}/api/feeds/changes`}
            className="inline-flex h-9 items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-ink"
          >
            赛事变更 RSS（截止 / 奖金 / 地点变动）
          </a>
          <a
            href={`${base}/api/feeds/rss`}
            className="inline-flex h-9 items-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-ink"
          >
            全部可报名 RSS
          </a>
        </div>
        <p className="mt-3 font-mono text-[11.5px] text-faint">
          数据每 6 小时采集一次 · 接口 <span className="text-muted">/api/feeds/&#123;rss|atom|ics|json&#125;?…</span> · 状态实时推导，过期赛事自动移出
        </p>
      </header>

      {/* Preset feeds */}
      <section className="mt-8" aria-labelledby="presets-heading">
        <h2 id="presets-heading" className="text-[19px] font-bold tracking-[-0.015em]">
          精选订阅源
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {PRESETS.map((p) => (
            <article
              key={p.key}
              className={`rounded-card border bg-surface p-4 sm:p-5 ${p.accent ? "border-ink" : "border-line"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-[16px] font-bold tracking-[-0.01em]">{p.title}</h3>
                  <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[11.5px] font-semibold text-ink">
                    {counts[p.key] ?? 0} 场
                  </span>
                </div>
                <Link href={searchHref(p.query)} className="text-[12.5px] font-medium text-muted transition-colors hover:text-accent">
                  在搜索页打开 →
                </Link>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{p.hint}</p>

              <dl className="mt-3 space-y-1.5">
                {(
                  [
                    ["rss", "RSS"],
                    ["ics", "ICS"],
                  ] as const
                ).map(([kind, label]) => (
                  <div key={kind} className="flex items-stretch gap-2">
                    <dt className="grid w-12 shrink-0 place-items-center rounded-lg bg-ink font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-white">
                      {label}
                    </dt>
                    <dd className="min-w-0 flex-1">
                      <code className="block select-all overflow-x-auto whitespace-nowrap rounded-lg border border-line/70 bg-paper px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-ink/85 no-scrollbar">
                        {feedUrl(base, kind, p.query)}
                      </code>
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-medium">
                <a href={feedUrl(base, "rss", p.query)} className="text-accent hover:underline" target="_blank" rel="noreferrer">
                  RSS ↗
                </a>
                <a href={feedUrl(base, "atom", p.query)} className="text-muted hover:text-accent hover:underline" target="_blank" rel="noreferrer">
                  Atom ↗
                </a>
                <a href={feedUrl(base, "ics", p.query)} className="text-muted hover:text-accent hover:underline" target="_blank" rel="noreferrer">
                  ICS ↗
                </a>
                <a href={feedUrl(base, "json", p.query)} className="text-muted hover:text-accent hover:underline" target="_blank" rel="noreferrer">
                  JSON ↗
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* How to use */}
      <section className="mt-10" aria-labelledby="clients-heading">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">How to use · 接入方式</div>
        <h2 id="clients-heading" className="mt-1 text-[19px] font-bold tracking-[-0.015em]">
          在阅读器、群机器人和日历里使用
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {CLIENT_NOTES.map((n) => (
            <div key={n.title} className="rounded-card border border-line bg-surface p-4 sm:p-5">
              <h3 className="text-[14.5px] font-bold">{n.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{n.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* URL reference */}
      <section className="mt-10" aria-labelledby="ref-heading">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Reference · 接口速查</div>
        <h2 id="ref-heading" className="mt-1 text-[19px] font-bold tracking-[-0.015em]">
          订阅地址怎么拼
        </h2>
        <div className="mt-4 overflow-hidden rounded-card border border-line bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-line bg-paper/70 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                  <th className="px-4 py-2.5 font-medium">格式</th>
                  <th className="px-4 py-2.5 font-medium">地址</th>
                  <th className="px-4 py-2.5 font-medium">Content-Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {(
                  [
                    ["RSS 2.0", `${base}/api/feeds/rss?category=ai&closing=7`, "application/rss+xml"],
                    ["Atom 1.0", `${base}/api/feeds/atom?mode=online`, "application/atom+xml"],
                    ["iCalendar", `${base}/api/feeds/ics?closing=7&sort=deadline`, "text/calendar"],
                    ["JSON Feed 1.1", `${base}/api/feeds/json?category=web3`, "application/feed+json"],
                    ["保存的筛选", `${base}/api/feeds/saved/{token}/{rss|atom|ics|json}`, "同上"],
                  ] as const
                ).map(([name, url, ct]) => (
                  <tr key={name} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{name}</td>
                    <td className="px-4 py-3">
                      <code className="block select-all break-all font-mono text-[11.5px] text-ink/85">{url}</code>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] text-muted">{ct}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
          参数与搜索页完全一致：<span className="font-mono">q</span>、<span className="font-mono">category</span>、<span className="font-mono">mode</span>、<span className="font-mono">city</span>、
          <span className="font-mono">country</span>、<span className="font-mono">continent</span>、<span className="font-mono">elig</span>、<span className="font-mono">prize</span>、<span className="font-mono">closing</span>、
          <span className="font-mono">from</span>、<span className="font-mono">to</span>、<span className="font-mono">free</span>、<span className="font-mono">fee</span>、<span className="font-mono">source</span>、<span className="font-mono">sort</span>。
          订阅源会导出整个筛选结果（最多 300 条），不受分页影响。
        </p>
      </section>

      <section className="mt-10 rounded-card bg-ink px-5 py-6 text-white sm:px-7">
        <h2 className="text-[19px] font-bold">为什么用订阅而不是每天来刷？</h2>
        <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-white/70">
          黑客松的截止日期经常变化、名额先到先得。把一个窄筛选（例如「上海 · 线下 · 14 天内截止」或「AI · 免费参加」）订阅成 RSS / 日历，新赛事和截止变动会主动出现在你每天已经在看的地方。
          所有日期、奖金与报名费请以主办方官方页面为准。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/" className="rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">
            去发现赛事
          </Link>
          <Link href="/?closing=7&sort=deadline" className="rounded-xl border border-white/20 px-4 py-2 text-[13px] font-semibold text-white hover:border-white">
            7 天内截止
          </Link>
          <Link href="/about" className="rounded-xl border border-white/20 px-4 py-2 text-[13px] font-semibold text-white hover:border-white">
            关于 HackDex
          </Link>
        </div>
      </section>

      <p className="mt-8 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
        HackDex Feeds · RSS 2.0 · Atom 1.0 · iCalendar (RFC 5545) · JSON Feed 1.1
      </p>
    </div>
  );
}

function queryToRecord(query: string): Record<string, string> {
  const rec: Record<string, string> = {};
  const usp = new URLSearchParams(query);
  usp.forEach((v, k) => {
    rec[k] = v;
  });
  return rec;
}

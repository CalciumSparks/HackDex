import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "关于 HackDex",
  description: "HackDex 是一个黑客松活动聚合搜索平台：多源采集、自动去重、字段级溯源，帮助开发者用最少时间找到值得参加的黑客松。",
};

const PRINCIPLES = [
  { title: "宁缺毋假", body: "只收录能追溯到官方页面或公开平台的赛事。抽不出的字段就留空并标注「未注明」，不猜测、不补写。" },
  { title: "来源可溯", body: "每一条赛事都展示它来自哪些来源、每个字段取自哪个来源、最近一次核验是什么时候。" },
  { title: "同一场只留一条", body: "同一赛事在多个平台转发时合并为一条 canonical event，同时保留所有原始记录供核对。" },
  { title: "过期比缺失更有害", body: "报名状态、截止时间在每次查询时按当前时间实时推导；已结束 / 已截止的活动默认不出现。" },
];

const ROADMAP = [
  { phase: "MVP · 现在", items: ["8 个公开数据源", "归一化与去重合并", "列表 + 日历 + 地图三视图", "字段级溯源详情页", "疑似重复审核队列"], done: true },
  { phase: "增长期", items: ["订阅提醒：RSS / ICS / Atom / JSON 订阅源与截止提醒", "新增来源：WaytoAGI 活动日历、Hackathon Radar", "主办方认领、纠错与信息变更追踪", "城市 / 赛道 / 国家专题落地页与动态 OG 图"], done: true },
  { phase: "平台期", items: ["开放 API v1（限流 + API Key + OpenAPI 文档）与 MCP Server", "个性化推荐、收藏与“我的 HackDex”", "主办方自助后台（认领通过后自助编辑）、找队友与作品展示", "月度数据报告、排行榜与截止提醒去重"], done: true },
];

export default function AboutPage() {
  return (
    <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
      <header className="border-b border-line pb-7 pt-9">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">About HackDex</div>
        <h1 className="mt-2 max-w-3xl text-[30px] font-bold leading-[1.15] tracking-[-0.03em] sm:text-[40px]">
          黑客松信息到处都是，{""}
          <span className="text-accent">但值得去的那一场不好找</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">
          官方平台、高校通知、社区群、公众号、海报……黑客松信息天然分散，同一场赛事在多个平台重复出现，过期信息又比没有信息更伤时间。
          HackDex 要做的是把这些信息<b className="font-semibold text-ink">抓到一起、去掉重复、整理成可筛选可搜索的结构</b>，让你在三十秒内判断「最近有什么值得报」。
        </p>
      </header>

      <section id="methodology" className="mt-8 grid gap-4 sm:grid-cols-2">
        {PRINCIPLES.map((p, i) => (
          <div key={p.title} className="rounded-card border border-line bg-surface p-5">
            <div className="font-mono text-[11px] text-faint">0{i + 1}</div>
            <h2 className="mt-1 text-[17px] font-bold tracking-[-0.01em]">{p.title}</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{p.body}</p>
          </div>
        ))}
      </section>

      <section className="mt-10">
        <h2 className="text-[20px] font-bold tracking-[-0.015em]">一条赛事在 HackDex 里经历什么</h2>
        <ol className="mt-4 grid gap-3 md:grid-cols-2">
          {[
            ["采集", "定时抓取 8 个公开来源，保存内容哈希与原始快照，内容没变就跳过。遵守各站 robots 与限频。"],
            ["归一化", "统一时区、地点词表、币种与折合人民币、赛道分类、参赛资格与队伍规模等受控字段。"],
            ["去重合并", "标题归一化后做 blocking 与相似度评分；同源已区分的活动不合并，高置信度才自动合并，其余进人工队列。"],
            ["仲裁与索引", "按来源可信度逐字段取值，冲突时降低置信度并保留各方说法；随后进入全文检索与分面索引。"],
            ["呈现与核验", "三视图 + 详情页；每个字段标注来源；状态每次查询实时推导；支持用户提交与纠错。"],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3 rounded-card border border-line bg-surface p-4">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-ink font-mono text-[12px] font-bold text-white">{i + 1}</span>
              <div>
                <div className="text-[14.5px] font-bold">{t}</div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{d}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[13px] text-muted">
          更详细的来源清单、字段覆盖率与最近合并记录见 <Link href="/sources" className="font-medium text-accent hover:underline">数据源与核验</Link> 页。
        </p>
      </section>

      <section className="mt-10">
        <h2 className="text-[20px] font-bold tracking-[-0.015em]">路线图</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {ROADMAP.map((r) => (
            <div key={r.phase} className={`rounded-card border p-5 ${r.done ? "border-ink bg-surface" : "border-line bg-surface/60"}`}>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${r.done ? "bg-green" : "bg-line-strong"}`} aria-hidden />
                <h3 className="text-[14.5px] font-bold">{r.phase}</h3>
              </div>
              <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-muted">
                {r.items.map((it) => (
                  <li key={it} className="flex gap-2">
                    <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${r.done ? "bg-green" : "bg-line-strong"}`} aria-hidden />
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-10 rounded-card bg-ink px-5 py-6 text-white sm:px-7">
        <h2 className="text-[19px] font-bold">数据说明</h2>
        <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-white/70">
          HackDex 是一个聚合索引项目，不主办任何赛事，也不代替主办方发布信息。所有赛事名称、简介、封面图等内容的权利归原主办方或原平台所有；我们仅展示摘要并链接回原始页面。
          所有日期与奖金请以主办方官方页面为准。若你是主办方或权利人，希望更正、补充或移除某条信息，请通过提交页面联系我们。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/" className="rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">去发现赛事</Link>
          <Link href="/sources" className="rounded-xl border border-white/20 px-4 py-2 text-[13px] font-semibold text-white hover:border-white">数据源与核验</Link>
          <Link href="/submit" className="rounded-xl border border-white/20 px-4 py-2 text-[13px] font-semibold text-white hover:border-white">提交 / 纠错</Link>
        </div>
      </section>
    </div>
  );
}

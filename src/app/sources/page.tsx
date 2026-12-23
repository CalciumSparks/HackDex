import type { Metadata } from "next";
import Link from "next/link";
import { getDb, jsonParse } from "@/lib/db";
import { getIndexStats } from "@/lib/search";
import { formatBeijing, formatCny } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "数据源与核验 · 这些黑客松信息从哪里来",
  description: "HackDex 采集的 8 个公开数据源、各自的采集方式、可信度权重，以及多源去重与字段溯源的方法论。",
};

interface SourceStat {
  id: string;
  name: string;
  kind: string;
  homepage: string;
  fetch_interval_minutes: number;
  trust_weight: number;
  robots_policy: string;
  adapter_config: string;
  enabled: number;
  last_run_at: string | null;
  last_status: string | null;
  last_error: string | null;
  last_record_count: number | null;
}

const KIND_LABEL: Record<string, string> = {
  api: "公开 JSON API",
  rss: "官方 RSS",
  html: "页面内嵌结构化数据",
  dataset: "开放数据集",
};

const SOURCE_NOTES: Record<string, { what: string; why: string }> = {
  devpost: {
    what: "全球最大的黑客松与项目提交平台。读取其公开的 open / upcoming 列表接口，涵盖报名中与即将开始的赛事。",
    why: "海外线上赛事覆盖最全，字段规整（主题、奖金、报名人数），作为英文学术 / 企业赛的主干源。",
  },
  mlh: {
    what: "Major League Hacking 赛季日历。读取赛季页面内嵌的结构化活动列表（2026 与 2027 赛季）。",
    why: "学生黑客松的权威日历，线下活动质量高；不含报名截止时间，因此截止信息依赖其他来源补齐。",
  },
  devfolio: {
    what: "印度及亚太地区最大的黑客松托管平台。列表页取活动清单，再对每个活动调用其公开详情接口补齐简介、地点与队伍规模。",
    why: "补充 Unstop 之外的印度 / 东南亚线下赛事，并提供场馆、队伍人数等细节。",
  },
  unstop: {
    what: "印度最大的学生竞赛平台。通过其公开的 hackathon 搜索接口按结束时间排序翻页，遇到整页过期即停止。",
    why: "印度线下校园黑客松密度最高；结构化奖金与报名截止字段完整。",
  },
  dorahacks: {
    what: "Web3 与前沿科技黑客松平台。读取其官方 RSS（feed.xml），其中带有奖金、时间线、地点、标签等结构化扩展字段。",
    why: "Web3 / 公链生态赛事的主要来源。RSS 只保留最近约 24 条，因此每次采集都会刷新最新列表。",
  },
  hackertrip: {
    what: "中文黑客松聚合站点（HackerTrip）。读取首页内嵌的活动列表（约 65 场，覆盖国内线下与海外中文友好赛事）。",
    why: "弥补国内赛事在英文平台上不可见的缺口；自带高德坐标，用于地图视图。",
  },
  hackathonweekly: {
    what: "HackathonWeekly 周周黑客松社区的公开活动日历接口。",
    why: "社区型、小型线下活动的补充来源；目前公开条目较少，权重较低，仅作佐证。",
  },
  waytoagi: {
    what: "WaytoAGI 活动日历（events.waytoagi.com）。读取其公开活动列表接口与活动详情页（活动页内嵌 JSON-LD Event 与完整介绍），仅保留黑客松 / 大赛 / 挑战赛 / 共创计划等赛事类活动。",
    why: "中文 AI 社区的活动日历，约 10 余场活跃赛事，报名截止与外部报名链接由平台维护，含部分其他来源没有的国内 AI 赛事。",
  },
  hackathonradar: {
    what: "Hackathon Radar（hackathonradar.com）。读取其公开的 upcoming 数据库分页页面（首页内嵌结构化列表，最多 8 页），聚合 40+ 平台的赛事。",
    why: "覆盖面最广的跨平台聚合源，可补充 Devpost / Devfolio / MLH / DoraHacks / Unstop 之外的赛事（如 Luma 活动）；因其本身是二次聚合，权重设为 0.72，原始来源在合并时胜出。",
  },
  awesomehackathon: {
    what: "GitHub awesome-hackathon 类社区列表：读取 HackHQ 的 listings.json 与 Hackathon Radar / HackTrack-EU / Awesome Egypt Tech Events 等 README 中的 Markdown 事件表（raw.githubusercontent.com，每个列表一次请求）。",
    why: "覆盖大量社区维护的线下与线上赛事（含 Luma / 主办方官网 / 高校活动）；因列表本身是聚合性质，权重设为 0.62，原始来源合并时胜出。",
  },
  university: {
    what: "高校官网通知公告页：读取哈工大「今日哈工大」、中科大、上海交大的通知列表，按标题筛选竞赛 / 大赛通知并抓取通知正文，用共享抽取器解析活动时间与报名截止。",
    why: "校园赛事（智能机器人创意大赛、3D 打印创新设计大赛等）通常只在高校官网发布，是英文平台覆盖不到的增量来源。",
  },
  articles: {
    what: "掘金文章（公开搜索接口 + 帖子详情页正文）与微信公众号文章（仅对已在索引中出现过的 mp.weixin.qq.com 文章链接做正文解析：og:title / og:description / content_noencode 正文）。",
    why: "中文社区与公众号是黑客松报名信息的重要首发渠道；公众号没有公开全站搜索（搜狗微信反爬），因此只做已知链接的文本抽取。即刻无公开检索接口，暂不接入。",
  },
  ethglobal: {
    what: "ETHGlobal 公开活动目录页（/events）。页面内嵌 React flight 载荷，含全部活动的结构化数组；仅保留 hackathon 类型、未结束或刚结束的活动。",
    why: "以太坊生态最权威的黑客松（ETHGlobal Tokyo / Lisbon / New York 等），自带城市对象与报名截止时间。",
  },
  hackclub: {
    what: "Hack Club Hackathons 公开 JSON API（upcoming 列表）。",
    why: "高中生黑客松社区日历，带城市 / 国家 / 经纬度，补充北美与全球学生线下赛。",
  },
  starfield: {
    what: "Starfield Labs（原 lablab.ai）AI 黑客松列表页。解析页面上的活动卡片（标题、简介、日期区间、Top prize、状态与线上标识）。",
    why: "AI 专项黑客松平台，补充线上 AI 赛事与模型/工具赞助赛道。",
  },
  hackathoncom: {
    what: "黑客松.com（黑客松雷达）发布的开放机器可读数据集（api/search.json），每日更新，包含 1800+ 条经过 publish_ready 校验的记录。",
    why: "中文优先的结构化数据，含大量国内赛事（天池、魔搭、赛氪、WaytoAGI 等）以及校验状态字段；其转载的 Devpost / 国际赛事会被去重合并回原赛事。",
  },
};

export default function SourcesPage() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, name, kind, homepage, fetch_interval_minutes, trust_weight, robots_policy, adapter_config, enabled,
              last_run_at, last_status, last_error, last_record_count
       FROM sources ORDER BY trust_weight DESC`,
    )
    .all() as unknown as SourceStat[];
  const stats = getIndexStats(db);
  const perSource = db
    .prepare(
      `SELECT es.source_id, COUNT(*) AS records, SUM(CASE WHEN es.is_active = 1 THEN 1 ELSE 0 END) AS active,
              COUNT(DISTINCT es.event_id) AS events_contributed,
              SUM(CASE WHEN e.source_count > 1 THEN 1 ELSE 0 END) AS in_merged
       FROM event_sources es JOIN events e ON e.id = es.event_id
       GROUP BY es.source_id`,
    )
    .all() as { source_id: string; records: number; active: number; events_contributed: number; in_merged: number }[];
  const perMap = new Map(perSource.map((r) => [r.source_id, r]));
  const merges = db
    .prepare(
      `SELECT ml.id, ml.method, ml.score, ml.note, ml.created_at, a.title AS from_title, a.slug AS from_slug, b.title AS into_title, b.slug AS into_slug
       FROM merge_log ml JOIN events a ON a.id = ml.from_event_id JOIN events b ON b.id = ml.into_event_id
       ORDER BY ml.id DESC LIMIT 12`,
    )
    .all() as { id: number; method: string; score: number | null; note: string | null; created_at: string; from_title: string; from_slug: string; into_title: string; into_slug: string }[];
  const pending = (db.prepare("SELECT COUNT(*) AS n FROM merge_candidates WHERE decision = 'pending'").get() as { n: number }).n;
  const mergedCount = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE merged_into IS NOT NULL").get() as { n: number }).n;
  const multiSource = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE is_active = 1 AND merged_into IS NULL AND source_count > 1").get() as { n: number }).n;
  const totalActive = stats.total;
  const coverage = (db.prepare(
    `SELECT SUM(start_date IS NOT NULL) AS d_date, SUM(reg_deadline IS NOT NULL) AS d_deadline, SUM(organizer IS NOT NULL) AS d_org,
            SUM(city IS NOT NULL OR mode = 'online') AS d_place, SUM(prize_cny IS NOT NULL AND prize_cny > 0) AS d_prize,
            SUM(description IS NOT NULL) AS d_desc, SUM(cover_image IS NOT NULL) AS d_cover, SUM(lat IS NOT NULL) AS d_coords,
            SUM(eligibility_raw IS NOT NULL) AS d_elig
     FROM events WHERE is_active = 1 AND merged_into IS NULL`,
  ).get() as { d_date: number; d_deadline: number; d_org: number; d_place: number; d_prize: number; d_desc: number; d_cover: number; d_coords: number; d_elig: number });
  const runs = db.prepare("SELECT id, started_at, finished_at, status, stats FROM runs WHERE kind='ingest' ORDER BY id DESC LIMIT 3").all() as { id: number; started_at: string; finished_at: string | null; status: string | null; stats: string | null }[];

  const coverageRows: { label: string; value: number }[] = [
    { label: "开始日期", value: coverage.d_date ?? 0 },
    { label: "报名 / 提交截止", value: coverage.d_deadline ?? 0 },
    { label: "主办方", value: coverage.d_org ?? 0 },
    { label: "地点（或线上）", value: coverage.d_place ?? 0 },
    { label: "可换算的奖金", value: coverage.d_prize ?? 0 },
    { label: "文字简介", value: coverage.d_desc ?? 0 },
    { label: "封面图", value: coverage.d_cover ?? 0 },
    { label: "城市坐标", value: coverage.d_coords ?? 0 },
    { label: "参赛资格说明", value: coverage.d_elig ?? 0 },
  ];

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 sm:px-6">
      <header className="border-b border-line pb-6 pt-8">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">Data pipeline</div>
        <h1 className="mt-2 text-[28px] font-bold tracking-[-0.03em] sm:text-[36px]">数据从哪里来，怎么保证可信</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted">
          HackDex 不是又一个「活动报名站」，而是一条<b className="font-semibold text-ink">多源采集 → 归一化 → 去重合并 → 可信索引</b>的数据管道。下面公开当前采集的 {rows.length} 个来源、每个来源的角色，以及合并与核验的规则。
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">回到全部赛事</Link>
          <Link href="/admin/merge" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">疑似重复队列（{pending}）</Link>
          <a href="/api/events" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">开放 JSON API</a>
        </div>
      </header>

      {/* Top-line metrics */}
      <section className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-4">
        <Metric value={String(totalActive)} label="规范化后的活跃赛事" />
        <Metric value={String(multiSource)} label="被 2 个以上来源交叉印证" accent />
        <Metric value={String(mergedCount)} label="已自动合并的重复记录" />
        <Metric value={String(stats.live)} label="当前可报名 / 进行中" />
      </section>

      {/* Sources */}
      <section className="mt-10">
        <h2 className="text-[20px] font-bold tracking-[-0.015em]">{rows.length} 个数据源</h2>
        <p className="mt-1 text-[13.5px] text-muted">按可信度权重从高到低排列。权重决定字段冲突时谁的取值胜出。</p>
        <div className="mt-4 space-y-3">
          {rows.map((s) => {
            const st = perMap.get(s.id);
            const note = SOURCE_NOTES[s.id];
            const kindLabel = KIND_LABEL[s.kind] ?? s.kind;
            return (
              <article key={s.id} className="rounded-card border border-line bg-surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[17px] font-bold">{s.name}</h3>
                      <span className="rounded-md bg-ink-soft px-2 py-0.5 font-mono text-[11px] text-muted">{s.id}</span>
                      <span className="rounded-md border border-line px-2 py-0.5 text-[11.5px] text-muted">{kindLabel}</span>
                    </div>
                    <a href={s.homepage} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-block font-mono text-[12px] text-faint hover:text-accent">{s.homepage} ↗</a>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="font-mono text-[20px] font-bold leading-none">{Math.round(s.trust_weight * 100)}</div>
                      <div className="mt-1 text-[11px] text-faint">可信度权重</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[20px] font-bold leading-none">{st?.active ?? 0}</div>
                      <div className="mt-1 text-[11px] text-faint">活跃记录</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[20px] font-bold leading-none text-accent">{st?.in_merged ?? 0}</div>
                      <div className="mt-1 text-[11px] text-faint">参与交叉印证</div>
                    </div>
                  </div>
                </div>
                {note ? (
                  <div className="mt-3 grid gap-2 text-[13.5px] leading-relaxed sm:grid-cols-2">
                    <div><span className="font-semibold text-ink">怎么采：</span><span className="text-muted">{note.what}</span></div>
                    <div><span className="font-semibold text-ink">为什么采：</span><span className="text-muted">{note.why}</span></div>
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line/70 pt-2.5 font-mono text-[11.5px] text-faint">
                  <span>频率：每 {Math.round(s.fetch_interval_minutes / 60)} 小时</span>
                  <span>
                    最近采集：{s.last_run_at ? formatBeijing(s.last_run_at, true) : "尚未运行"}{" "}
                    <span className={s.last_status === "ok" ? "text-green" : s.last_status === "error" ? "text-accent" : ""}>{s.last_status ?? ""}</span>
                  </span>
                  <span>单次记录：{s.last_record_count ?? 0}</span>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-faint">合规：{s.robots_policy}</p>
                {s.last_error ? <p className="mt-1.5 rounded-lg bg-accent-soft px-2.5 py-1.5 text-[12px] text-accent">上次错误：{s.last_error}</p> : null}
              </article>
            );
          })}
        </div>
      </section>

      {/* Methodology */}
      <section id="methodology" className="mt-12 rounded-card border border-line bg-surface p-5 sm:p-7">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">Methodology</div>
        <h2 className="mt-1.5 text-[22px] font-bold tracking-[-0.02em]">去重、合并与字段溯源怎么做的</h2>
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-[15px] font-bold">1 · 归一化</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed text-muted">
              <li>时间统一存 UTC，展示为北京时间；只有日期没有时刻的截止时间按当日 23:59 处理。</li>
              <li>地点映射到受控的城市 / 国家 / 大洲词表，并估算经纬度；来源自带坐标时优先采用。</li>
              <li>奖金统一折算为人民币（固定参考汇率），原币种金额与原文保留在 <code className="rounded bg-ink-soft px-1 font-mono text-[12px]">prize_raw</code>。</li>
              <li>赛道映射到 13 个受控分类；Devpost 主题名、黑客松.com 领域名直接映射，其余用关键词分类。</li>
            </ul>
          </div>
          <div>
            <h3 className="text-[15px] font-bold">2 · 去重合并</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed text-muted">
              <li>标题先去版本号、月份、副标题与通用词（黑客松 / 挑战赛 / AI / hackathon…），再比较基础名、词集合与中文二元组。</li>
              <li>同一来源已经区分开的两个活动（如「Craft N Code 比哈尔」与「Craft N Code 旁遮普」）不会被合并。</li>
              <li>只有标题高度一致且日期 / 主办方 / 域名相互印证时才自动合并；其余疑似对进入人工审核队列。</li>
              <li>合并后保留一条 canonical 事件，原始记录一对多挂在下面，用于溯源与后续字段冲突消解。</li>
            </ul>
          </div>
          <div>
            <h3 className="text-[15px] font-bold">3 · 字段仲裁</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed text-muted">
              <li>多源记录同一字段时，取可信度权重更高的一方；报名截止时间取最早的真实「报名」截止。</li>
              <li>中文标题 / 简介优先展示，英文原题保留为别名；URL 优先指向非聚合平台的官方地址。</li>
              <li>每个字段记录来源与可信度（多源冲突时下调），赛事详情页逐字段标注。</li>
            </ul>
          </div>
          <div>
            <h3 className="text-[15px] font-bold">4 · 状态与时效</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px] leading-relaxed text-muted">
              <li>状态不是存出来的，而是每次查询时按当前时间实时推导：报名中 / 即将截止（≤3 天）/ 即将开放 / 进行中 / 已截止 / 已结束。</li>
              <li>来源列表中消失的记录会被标记为非活跃，不再出现在可报名结果里。</li>
              <li>每条记录保留最近核验时间；超过 14 天未核验的标记为「待核验」。</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Field coverage */}
      <section className="mt-8 grid gap-5 lg:grid-cols-2">
        <div className="rounded-card border border-line bg-surface p-5">
          <h2 className="text-[17px] font-bold">字段覆盖率</h2>
          <p className="mt-1 text-[12.5px] text-muted">当前 {totalActive} 条活跃赛事中，各字段有值的比例（这是搜索体验的地基）。</p>
          <div className="mt-4 space-y-3">
            {coverageRows.map((r) => {
              const pct = totalActive > 0 ? Math.round((r.value / totalActive) * 100) : 0;
              return (
                <div key={r.label}>
                  <div className="mb-1 flex items-baseline justify-between text-[13px]">
                    <span className="text-ink/85">{r.label}</span>
                    <span className="font-mono text-[12px] text-muted"><span className="font-semibold text-ink">{r.value}</span> / {pct}%</span>
                  </div>
                  <div className="h-[6px] w-full overflow-hidden rounded-full bg-ink-soft" aria-hidden>
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "#257de0" }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[12px] text-faint">条形为单一色相（同一指标的量级），未达到 100% 说明部分来源未公布该字段，而不是抓取失败。</p>
        </div>

        <div className="flex flex-col gap-5">
          <div className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-[17px] font-bold">最近合并记录</h2>
            <p className="mt-1 text-[12.5px] text-muted">同一场赛事被多个来源同时收录时，重复的那条会被合并到信息更完整的主条目。</p>
            {merges.length === 0 ? (
              <p className="mt-3 text-[13px] text-muted">暂无自动合并记录。</p>
            ) : (
              <ul className="mt-3 divide-y divide-line/70">
                {merges.slice(0, 8).map((m) => (
                  <li key={m.id} className="py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${m.method === "auto" ? "bg-green-soft text-green" : "bg-blue-soft text-blue"}`}>{m.method === "auto" ? "自动合并" : "人工合并"}</span>
                      {m.score !== null ? <span className="font-mono text-[11px] text-faint">score {m.score.toFixed(2)}</span> : null}
                      <span className="font-mono text-[11px] text-faint">{formatBeijing(m.created_at, true)}</span>
                    </div>
                    <div className="mt-1 leading-snug">
                      <span className="text-muted line-through decoration-line-strong">{m.from_title}</span>
                      <span className="mx-1.5 text-faint">→</span>
                      <Link href={`/events/${m.into_slug}`} className="font-semibold hover:text-accent">{m.into_title}</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-[17px] font-bold">最近采集运行</h2>
            <ul className="mt-3 space-y-2.5">
              {runs.map((r) => {
                const statsArr = jsonParse<{ sourceId: string; fetched: number; created: number; attached: number; updated: number; errors: string[] }[]>(r.stats, []);
                return (
                  <li key={r.id} className="text-[12.5px]">
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-muted">#{r.id} · {formatBeijing(r.started_at, true)}</span>
                      <span className={r.status === "ok" ? "text-green" : "text-amber"}>{r.status}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-faint">
                      {statsArr.map((s) => (
                        <span key={s.sourceId}>{s.sourceId}：{s.fetched} 条{s.errors.length ? `（${s.errors.length} 错误）` : ""}</span>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* Disclaimer */}
      <section className="mt-8 rounded-card border border-line bg-ink px-5 py-5 text-white sm:px-7">
        <h2 className="text-[17px] font-bold">声明与纠错</h2>
        <p className="mt-1.5 max-w-3xl text-[13.5px] leading-relaxed text-white/70">
          所有赛事信息均来自公开来源并在详情页标注出处；时间、奖金等字段可能随主办方调整而变化，最终请以官方页面为准。如果你发现信息过期、错误，或你是主办方希望更正条目，请通过「提交赛事」页反馈。奖金折合人民币仅为参考估算（当前参考汇率：1 USD ≈ ¥7.2，其余币种为固定参考值）。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/submit" className="rounded-xl bg-white px-4 py-2 text-[13px] font-semibold text-ink hover:bg-accent hover:text-white">提交新赛事 / 纠错</Link>
          <Link href="/about" className="rounded-xl border border-white/20 px-4 py-2 text-[13px] font-semibold text-white hover:border-white">关于 HackDex</Link>
        </div>
      </section>
    </div>
  );
}

function Metric({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="bg-surface px-4 py-4">
      <div className={`text-[28px] font-bold leading-none tracking-[-0.02em] ${accent ? "text-accent" : ""}`}>{value}</div>
      <div className="mt-1.5 text-[12.5px] text-muted">{label}</div>
    </div>
  );
}

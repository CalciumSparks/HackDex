# HackDex · 黑客松活动聚合搜索平台

> 一个搜索框，找到全网正在报名的黑客松。**多源采集 → 归一化 → 去重合并 → 可信索引**。

HackDex 不是"又一个活动网站"，而是一个面向黑客松领域的**小型垂直搜索引擎 + 数据管道**。护城河在数据链路上：把散落在 8 个公开来源的赛事抓到一起、同一场只保留一条、每个字段标注来自哪里、何时核验，再用分面检索 + 三视图（列表 / 日历 / 地图）呈现。

---

## 快速开始

环境要求：Node.js ≥ 22.5（使用内置 `node:sqlite`，无需安装原生数据库依赖）。

```bash
npm install
npm run ingest      # 抓取 8 个数据源 → 归一化 → 去重 → 写入 data/hackdex.db（首次约 50 秒）
npm run dev         # 启动开发服务器 http://localhost:3000
# 或生产模式
npm run build && npm start
```

其它命令：

| 命令 | 作用 |
| --- | --- |
| `npm run ingest -- --only devpost,mlh` | 只跑指定数据源 |
| `npm run ingest -- --quick` | 快速模式（适配器可减少翻页） |
| `npm run dedupe` | 查看疑似重复人工审核队列 |
| `npm run dedupe -- --scan` | 重新扫描全库重复 |
| `npm run dedupe -- --merge <id>` / `--reject <id>` | 命令行合并 / 标记非重复 |
| `npm run verify -- --limit 200` | 校验官网 / 报名链接可达性（HEAD→GET 兜底），写回 `link_status` |
| `npm run stats` | 索引健康报告：来源、字段覆盖率、状态分布、数据质量指标 |
| `npm run digest` | 生成并保存月度数据报告（`digest_runs` + `data/export/report-YYYY-MM.md` + `reports.json`） |
| `npm run mcp` | 启动 MCP stdio server（`--db <path>` 可指定数据库） |
| `npm run export` | 导出静态 `data/export/events.json`、`closing.json`、`feed.xml`、`categories.json` |
| `npm test` | 82 个测试：单元 + 端到端（解析、去重、地理、状态机、FTS、API v1 限流、MCP 握手、主办方自助编辑、账号认证、发帖 / 评论 / 举报、后台事件与投稿审核） |
| `npm run typecheck` | TypeScript 全量类型检查 |

> 定时采集：用系统 cron / Windows 任务计划程序每 6 小时执行一次 `npm run ingest && npm run verify && npm run export` 即可。所有写入都是幂等的，重复运行只会更新发生变化的记录。

---

## 页面与接口

| 路由 | 说明 |
| --- | --- |
| `/` | 搜索主场景：全局搜索框 + 左侧分面筛选 + 列表（首屏精选卡片） |
| `/calendar` | 六个月的月历视图，单格显示当天开始的赛事、进行中的多日活动与当天结束数，`+N 场` 跳到当天列表 |
| `/map` | 线下 / 混合赛事的全球分布，城市聚合圆点、城市排行、点击查看该城市赛事 |
| `/events/[slug]` | 详情页：关键事实（含**报名费用**）、逐字段来源标注、各来源原始说法对比表、相关赛事、JSON-LD 结构化数据 |
| `/sources` | 数据源与核验：8 个来源的方法、可信度权重、字段覆盖率、最近合并记录、最近采集运行 |
| `/admin/merge` | 疑似重复人工审核队列（合并 / 非重复 / 撤销 / 重新扫描） |
| `/submit` | 主办方 / 用户提交新赛事或纠错 |
| `/about` | 产品理念、数据流水线与路线图 |
| `GET /api/events` | 公开只读 JSON API，支持与搜索页相同的全部筛选参数（`q` `category` `mode` `closing` `prize` `sort` `page` `size` …） |
| `GET /api/events/[slug]` | 单条赛事完整数据（含所有合并来源记录与字段来源映射） |
| `POST /api/submit` | 提交表单后端（校验链接与日期、1 小时去重） |
| `/sitemap.xml` · `/robots.txt` · `/manifest.webmanifest` | SEO 与 PWA 基础 |

---

## 增长期（v0.2）

- **订阅源（RSS / Atom / ICS / JSON）**：`/api/feeds/{rss,atom,ics,json}?<任意搜索参数>` 为公开订阅源；搜索页工具栏的「订阅更新」把当前筛选保存为一个订阅（`POST /api/subscribe`），生成 `/api/feeds/saved/{token}/{kind}` 链接，可随时 `DELETE /api/subscribe/{token}` 退订；`/feeds` 页列出预设订阅源与用法。`npx tsx src/cli/remind.ts --days 7` 输出临近截止报告。
- **新数据源**：WaytoAGI 活动日历、Hackathon Radar（共 10 个来源）。
- **主办方认领与纠错**：赛事详情页的「我是主办方 · 认领 / 更正」「纠错」表单 → `/api/claims`、`/api/corrections`；`/admin/claims` 审核队列（批准 / 拒绝 / 重新打开）。审核不会直接改赛事数据，只做标记。
- **信息变更追踪**：每次采集时对 12 个关键字段做前后对比，写入 `event_changes`；详情页显示「最近变动」，`/api/feeds/changes` 提供 RSS。
- **通知**：`src/lib/notify.ts` 的 `sendEmail` 在配置 `HACKDEX_WEBHOOK_URL` 时 POST 到 webhook，否则安全跳过并记录日志（不引入新依赖）；`src/cli/notify.ts` 向订阅邮箱发送截止摘要；`/submit` 可选填邮箱用于截止前提醒。
- **SEO 落地页与动态 OG**：`/cities/[城市]`、`/topics/[赛道]`、`/countries/[代码]` 由索引实时生成（ItemList + BreadcrumbList JSON-LD、canonical、分页、相关链接），`/landing` 汇总；`/opengraph-image` 与 `/events/[slug]/opengraph-image` 用 `next/og` 动态生成 1200×630 卡片；`sitemap.xml` 收录城市 / 国家 / 赛道专题页。
- **搜索补齐**：大洲 / 国家 / 城市筛选与分面、状态分面（选「已结束」时自动放开 live 范围）、报名费分面、地理回填（30+ 高校 / 场馆名 → 城市推断、国家码 → 大洲补全）。

## 架构

```
数据源 → 采集（fetcher + 适配器） → 归一化（normalize / geo / money / taxonomy）
      → 去重合并（dedupe / merge） → SQLite（relations + FTS5 索引）
      → 查询层（分面、实时状态推导、打分） → Next.js App Router 页面 / API
```

```
src/
├── app/                    # Next.js App Router 页面 + API routes
│   ├── page.tsx            # 发现 / 搜索结果页
│   ├── calendar/ map/      # 日历、地图视图
│   ├── events/[slug]/      # 详情页
│   ├── sources/ about/ submit/ admin/merge/
│   └── api/                # events、events/[slug]、submit、admin/merge
├── components/             # EventCard、FilterSidebar、SearchBar、CalendarView、MapView 等
├── lib/
│   ├── db.ts               # node:sqlite 连接 + schema
│   ├── types.ts            # NormalizedRecord / EventRow / EventView
│   ├── taxonomy.ts         # 受控词表：13 个赛道、状态、参与形式、参赛资格
│   ├── geo.ts              # 离线地理词表（80+ 国家、170+ 城市、美州区号回退）
│   ├── money.ts            # 奖金文本解析 + 50+ 币种折合人民币
│   ├── dates.ts status.ts  # 日期解析、实时状态推导机
│   ├── dedupe.ts           # 标题归一化、相似度评分、blocking、可自动合并判定
│   ├── search.ts           # FTS5 中文查询构建、disjunctive 分面、排序打分
│   ├── ingest/
│   │   ├── fetcher.ts      # 礼貌抓取（UA、压缩、重试、内容哈希、原始快照）
│   │   ├── normalize.ts    # 记录归一化、资格/队伍/费用启发式
│   │   ├── merge.ts        # 多源字段仲裁 + 字段级置信度
│   │   ├── pipeline.ts     # 写库、增量判断、消歧、自动合并、FTS 重建
│   │   └── sources/        # 8 个适配器
│   ├── mapdata.ts          # d3-geo + world-atlas TopoJSON 投影、城市聚合
│   └── url.ts format.ts    # 查询串状态、格式化
├── cli/                    # ingest / dedupe / verify / stats / export
└── tests/unit.test.ts      # 31 个测试
data/
├── hackdex.db              # SQLite 主库（WAL）
├── raw/<source>/           # 每次内容变化的原始快照（sha256 命名）
└── export/                 # 静态 JSON / RSS 导出
```

---

## 数据源（16 个）

| 来源 | 方式 | 可信度 | 角色 |
| --- | --- | --- | --- |
| **Devpost** | 公开 JSON `api/hackathons`（open + upcoming 全量翻页） | 0.92 | 全球线上赛事主干 |
| **MLH** | 赛季页内嵌 JSON（2027 + 2026） | 0.90 | 学生 / 线下赛事权威日历 |
| **Devfolio** | 列表页 `__NEXT_DATA__` + 公开详情 API 补全简介/地点/队伍 | 0.85 | 印度与亚太线下赛事 + 细节字段 |
| **DoraHacks** | 官方 RSS `feed.xml`（结构化 `dh:*` 扩展） | 0.85 | Web3 / 前沿科技 |
| **HackerTrip** | 首页 RSC flight 载荷中的 `initialHackathons`（约 65 场） | 0.80 | 中文优先、国内线下 + 自带高德坐标 |
| **WaytoAGI 活动日历** | 公开 `/api/events` 列表 + 活动详情页内嵌 JSON-LD（仅赛事类活动） | 0.78 | 中文 AI 社区日历，补充国内 AI 赛事 |
| **Hackathon Radar** | 公开 upcoming 数据库页内嵌列表（最多 8 页） | 0.72 | 跨平台聚合补充（含 Luma 等来源），原始来源合并胜出 |
| **ETHGlobal** | `/events` 页 RSC flight 载荷（仅 hackathon） | 0.90 | 以太坊生态旗舰黑客松 |
| **Hack Club Hackathons** | 公开 JSON API（upcoming） | 0.78 | 高中生 / 青年线下赛，带经纬度 |
| **Starfield Labs** | 列表页活动卡片（data-slot HTML 解析） | 0.74 | AI 专项黑客松（原 lablab.ai） |
| **GitHub Awesome Lists** | 社区列表 README / listings.json（raw.githubusercontent.com） | 0.62 | 社区维护的全球赛事表 |
| **高校官网通知公告** | 通知列表页 + 通知正文（哈工大 / 中科大 / 上交） | 0.86 | 校园竞赛的一手增量来源 |
| **掘金 / 公众号文章** | 掘金公开搜索 + 帖子页；公众号已知链接正文 | 0.55 | 中文社区与公众号的报名首发 |
| **黑客松.com 开放数据** | 每日更新的 `api/search.json`（1800+ 条，保留活跃窗口） | 0.80 | 中文结构化数据（天池/魔搭/赛氪/WaytoAGI 等） |
| **Unstop** | 公开 `api/public/opportunity/search-result`（按结束时间排序，整页过期即停） | 0.72 | 印度校园线下赛事 |
| **HackathonWeekly** | 公开 `/api/events` | 0.65 | 社区活动补充 |

合规：每个源在 `sources.robots_policy` 里写明策略，全部遵守 robots.txt，串行请求 + 延迟，仅存摘要与链接并显著标注来源。

---

## 归一化与去重（最核心的部分）

### 1. 归一化

- **时间**：统一 UTC 存储、北京时间展示；纯日期型截止时间按当日 `23:59:59Z` 处理并保留 `deadline_kind`（registration / submission）。
- **地点**：受控国家/城市词表 + 经纬度；来源自带坐标优先；`resolveLocation` 支持 "City, State, CC"、州回退、中文城市、仅国家等形态。
- **奖金**：`parsePrizeText` 处理 Devpost 的 `<span data-currency-value>`、`$CAD`、`₹`、`€` 以及中文"总奖池 20 万元"、"第一名 ¥8000…"（多档求和）；规则是**奖池声明优先于分档明细，其次取首个金额**；统一折算人民币并保留 `prize_raw`。
- **赛道**：13 个受控分类；源标签（Devpost themes、黑客松.com domains）直接映射，其余用关键词正则分类。
- **报名费用**：`parseFeeText` 从标题 / 简介 / 资格说明中提取「免费参加」「0 报名费」「¥50/人」「Registration Fee: ₹499 per member」「S$68」等表述，输出 `cost`（free / paid / unknown）、金额、币种、折合人民币、是否按队收取和证据原句；奖金 / 差旅 / 培训等金额会被排除。筛选栏提供「免费参加 / 需要报名费 / 已知报名费金额」分面，卡片与详情页均展示，API 返回 `cost / fee_amount / fee_currency / fee_cny`。

### 2. 去重合并

1. **标题归一化**：去副标题（`:` / `—` / `｜`）、版本号/年份/月份/序数词（`2027`、`9.0`、`SKYVEX'27` → 届次 `27`）、通用词（hackathon / ai / build / 黑客松 / 挑战赛 / 线上 …）。
2. **相似度**：基础名精确/包含匹配、特征词 Dice、非前缀共享的字符 bigram 打折、中文去泛化词后的二元组 Dice；单一共享词（`good`）封顶 0.52。
3. **证据组合**：同主办方 + 日期重叠 + 标题 ≥0.5 → 加权；届次冲突（2026 vs 2027）直接否决；线下且国家不同打折。
4. **同源保护**：如果两个条目已经被同一来源分别收录（如 `Craft N Code 比哈尔` 与 `Craft N Code 旁遮普`），不视为重复。
5. **自动合并阈值**：标题 ≥0.9 且有日期重叠 / 主办方 / 域名任一印证，或标题 ≥0.8 + 主办方 + 日期；其余进入人工队列（`/admin/merge` 或 `npm run dedupe`），同名但相隔 120 天以上或跨国线上的视为系列赛不同届，不进队列。
6. **合并结果**：保留信息更完整的条目（来源数→可信度→完整度→中文→更早 id），旧 slug 永久重定向，`merge_log` 留痕。

### 3. 字段仲裁与溯源

- 多源记录同一字段时取可信度权重最高者；报名截止取最早的显式 `registration` 截止；URL 优先非聚合平台的官方地址；中文标题/简介优先，英文原题保留为 `title_alt`。
- 每个字段记录来源与可信度（多源冲突时 ×0.8），详情页逐字段展示来源 pill 与可信度 tooltip。
- `event_sources` 保存每个来源的原始抽取 JSON、内容哈希、首次/最近发现时间、变更时间。

### 4. 增量与状态

- 两级增量：HTTP 内容 sha256（未变不写快照）+ 记录级语义哈希（排除 `verifiedAt` 与高频刷新的报名人数）。
- 完整列表型来源中消失的记录自动置为非活跃。
- 状态**不落库**，查询时实时推导：`upcoming / open / closing_soon(≤3天) / ongoing / closed / ended / unknown`。

---

## 搜索与索引

- SQLite + FTS5（`unicode61 remove_diacritics 2`）。中文采用**查询侧与索引侧一致的二元组切分**（`黑客松 → "黑客 客松"`），拉丁词前缀匹配，混合词拆段 AND；用户输入中的 FTS 操作符全部被引号转义，异常时退回 LIKE 并标记 `degraded`。
- 分面（disjunctive）：赛道、形式、状态、大洲/国家/城市、参赛资格、来源、奖金档、截止窗口；每个维度的计数基于"除自身外全部筛选生效"的结果集。
- 综合排序分：`文本相关性（标题命中优先、远距离描述命中降权）+ 状态权重 + 截止临近度 + 信息完整度 + 来源可信度 + 多源印证`；支持按截止最近、即将开始、奖金、最新收录、完整度排序。
- 索引规模 800–1000 条时查询约 10–30 ms；查询层与存储解耦，量级上来后可平迁 Meilisearch / OpenSearch。

---

## 当前数据快照（2026-12-22 首次采集）

- 8 个来源全部 `ok`：Devpost 153 · MLH 72 · Devfolio 24 · Unstop 200 · DoraHacks 24 · HackerTrip 65 · HackathonWeekly 1 · 黑客松.com 475（保留窗口）
- 规范化活跃赛事 **823** 条；**477** 条可报名 / 进行中；**156** 条被 ≥2 个来源交叉印证；自动合并 8 条重复；人工队列 4 条（均为同名系列赛待人工确认，如 `HackRift` vs `HackRift 2026`）
- 字段覆盖：开始日期 99% · 截止时间 90% · 主办方 90% · 形式 97% · 地点 88% · 可换算奖金 50% · 简介 100% · 封面 62% · 城市坐标 32% · 资格说明 48%
- 链接校验 216 条（7 天内已检的跳过）：ok 196 · redirect 13 · dead 1 · unknown 6

代表性多源合并：`雾客松 WAKEATHON 2027`（HackerTrip + 黑客松.com）、`CruzHacks 2027`（Devpost + MLH + 黑客松.com）、`ETHChiangmai & Longevity Hackathon 2026`（Devfolio + HackerTrip + 黑客松.com，含三处不同截止日期，取最早报名截止并保留各方说法）。

### 已知局限 / 下一步

- 纯中文标题的 slug 是 `ht-<hash>`（无拼音转写）；可通过拼音库或人工短链优化。
- 报名人数为采集时点快照，未做时间序列。
- MLH 不公布报名截止，依赖其他来源补齐（或按活动开始日兜底）。
- 黑客松.com 数据集的 `city` 字段部分为场馆名，地理编码只识别到国家/部分城市。
- 路线图：订阅提醒（RSS/ICS 已导出 feed）、更多国内来源（Luma、高校通知、公众号）、主办方认领、MCP Server。


---

## 报名费用（Registration Fee）

每条赛事都带结构化的报名费用字段，来源是各数据源的原文：

```json
{
  "cost": "paid",
  "fee_raw": null,
  "fee_amount": 799,
  "fee_currency": "INR",
  "fee_cny": 69,
  "fee_evidence": "Shortlisted teams must pay a participation fee of ₹799 per team of 4 members",
  "fee_per_team": 1
}
```

- `cost`：`free`（原文明确免费）/ `paid`（需报名费，金额可能未知）/ `unknown`（来源未提及）。Devpost、MLH 等平台本身不向参赛者收费，适配器直接声明为 `free`；其余从描述文本中解析。
- 筛选：`/?fee=free`、`/?fee=paid`、`/?fee=amount`；API：`/api/events?fee=paid`。
- 详情页展示费用结论、原币金额（每人 / 每队）、折合人民币、以及判定所依据的原文句子。
- 提交表单与审核接口都接受 `fee_raw` 字段。
- 解析优先级：带金额的收费声明 > 明确免费 > 模糊收费；奖金 / 差旅 / 培训 / 住宿等语境里的金额不会被误判为报名费。

---

## 平台期（v0.3）

- **开放 API v1**：`/api/v1/events`（与搜索页相同的筛选参数 + `page_size`）、`/api/v1/events/[slug]`、`/api/v1/hackathons/closing?days=14`、`/api/v1/keys`（创建 / 列表 / 吊销 API Key）。匿名 60/min · 1000/day；免费 Key（`X-API-Key: hd_live_…`）120/min · 5000/day；partner 600/min · 50000/day。响应头带 `X-RateLimit-*`，超限 429 + `Retry-After`，CORS `*`，缓存头。`/api/v1/openapi.json` 提供 OpenAPI 3.1 描述，`/api/docs` 是可读文档页。
- **MCP Server**：`npm run mcp`（stdio，`@modelcontextprotocol/sdk`）暴露 `search_hackathons` / `get_hackathon` / `closing_soon` / `list_sources` / `stats` 五个工具，AI 助手可直接查询本地 SQLite 索引；`--db <path>` 或 `HACKDEX_DB` 指定数据库。说明见 `src/mcp/README.md`。
- **个性化推荐与收藏**：赛事卡片 / 详情页的收藏按钮、「不感兴趣」、`localStorage` 中的兴趣画像（收藏 / 浏览 / 关注赛道），首页 `为你推荐` 区块（无画像时显示兴趣 onboarding），`/me` 管理收藏、浏览记录、关注与推荐。全部在本机浏览器完成，无需登录。
- **找队友与作品展示**：`/teams` 与 `/events/[slug]/team` 组队帖（发布、按赛事筛选、自动过期、后台关闭）；`/projects` 与 `/events/[slug]/projects`、`/projects/[id]` 作品集（提交后返回 `owner_token` 用于编辑 / 删除，服务端校验）。`/admin/teams` 管理组队帖。
- **数据报告与排行榜**：`/reports` 实时排行榜（奖金榜 / 截止榜 / 多源印证榜 / 热门赛道 / 热门城市与赛道）与月度数据报告；`/reports/[period]` 历史归档；`npm run digest` 生成并持久化月度快照（`digest_runs` + `data/export/report-YYYY-MM.md`）；`/api/reports/latest`、`/api/reports/[period]`。
- **主办方自助后台**：认领审核通过时自动签发一次性编辑链接（`/organizer/[token]`，服务端只存 sha256 哈希，180 天有效，可吊销）。主办方可在自助页修改 13 个白名单字段（标题、主办方、起止 / 截止日期、形式、城市、奖金、官方 / 报名链接、参赛资格、队伍规模、报名费），服务端逐字段校验并写入 `event_changes`、设置 `manual_override=1`（自动采集不再覆盖）；`/admin/organizer` 可查看 / 吊销 / 重新签发。API：`GET|PATCH /api/organizer/[token]`、`POST /api/admin/organizer`。
- **截止提醒去重**：`src/cli/remind.ts` 增加 `--mark-sent`（按 (订阅, 赛事, 期限分桶) 写入 `notification_log` 去重）、`--watch --every N` 守护循环与 `already_notified` 标记。
- **测试**：`npm test` 现为 48 个测试（37 单元 + 9 API v1 + 2 MCP），CI 额外运行 `tests/mcp.test.ts`。

## v0.4 账号 · 后台 · 发帖（v0.4.0）

**半结构化数据源（共 13 个来源）** — `src/lib/ingest/html.ts` 提供无依赖 HTML 解析工具（实体解码、标签剥离、锚点/JSON-LD 提取、Next.js RSC flight 载荷解码 + 括号平衡扫描）：
- **ETHGlobal**（`ethglobal`，0.90）：`/events` 页 RSC 载荷中的完整活动数组，仅保留 hackathon 类型、未结束或刚结束的活动；自带城市对象、报名截止与线上/线下标识。
- **Hack Club Hackathons**（`hackclub`，0.78）：公开 JSON API（upcoming），含城市 / 国家 / 经纬度，面向高中生的线下赛。
- **Starfield Labs**（`starfield`，0.74，原 lablab.ai）：列表页活动卡片（data-slot 属性）——标题、简介、日期区间、Top prize、状态与线上标识；日期区间解析覆盖 4 种英文格式。

**账号系统** — `/login`（登录 / 注册，含 `?next=` 回跳）、`/account`（资料编辑、修改密码、站内通知、我的组队帖 / 作品 / 投稿、退出）、`/u/[handle]` 公开主页、顶栏 `UserMenu`（登录态 / 头像菜单 / 未读角标）。密码 scrypt + 随机盐、恒定时间比较；会话为随机令牌（服务端只存 sha256），httpOnly + SameSite=Lax Cookie（30 天），修改密码撤销全部旧会话；登录失败按 IP 与账号双维度限流（15 分钟 10 次），注册每 IP 5 次/小时；首位管理员通过 `ADMIN_SETUP_TOKEN` 环境变量初始化，之后由管理员在后台提升。API：`/api/auth/{register,login,logout,me,password}`、`/api/notifications`、`/api/users/[handle]`。

**管理后台** — `/admin` 运营总览（KPI、14 天动态柱状图、待处理队列、最近采集、操作审计、字段覆盖率）；`/admin/events` 赛事管理（搜索筛选、精选 / 隐藏 / 恢复 / 刷新、新建赛事、白名单字段编辑：日期 / 地点 / 奖金 / 报名费 / 赛道 / 资格 / 标签，改动写入 `event_changes` 并置 `manual_override`）；`/admin/submissions` 投稿审核（通过 → 新建人工赛事或合并到已有赛事、驳回、重开，并通知投稿人）；`/admin/posts` 举报队列 + 内容管理（组队帖 / 作品 / 评论 隐藏、恢复、删除）；`/admin/users` 用户管理（提升 / 降级、封禁 7/30/90/365 天、解封，不能降级 / 封禁自己或最后一位管理员）；`/admin/claims`、`/admin/merge`、`/admin/organizer` 均套用统一 `AdminFrame` 导航并显示待处理计数；`/admin/audit` 审计日志。权限：管理员会话（或 `HACKDEX_ADMIN_OPEN=1` 本地开放）；库里尚无管理员时 API 处于 bootstrap 模式。API：`/api/admin/{overview,events,events/[id],submissions,submissions/[id],reports,reports/[id],content,users,users/[id],audit}`。

**发帖系统** — 登录用户发布组队帖 / 作品自动绑定账号（`user_id`），卡片显示 `@handle` 并链接公开主页；本人可在站内编辑 / 关闭 / 删除自己的内容（匿名发布仍保留 `owner_token` 机制）。新增**评论**（组队帖与作品下，支持账号或匿名，被隐藏的内容禁止新评论）与**举报**（组队帖 / 作品 / 评论，5 类原因，同 IP 去重，每 IP 10 次/小时），举报进入后台队列处理后同步隐藏 / 删除内容。API：`/api/reports`、`/api/comments`、`/api/comments/[id]`、`PATCH /api/teams/[id]`、`PATCH|DELETE /api/projects/[id]`（支持账号所有者或管理员）。

**测试**：`npm test` 现为 **75 个测试**（unit 43 + api-v1 9 + mcp 2 + organizer 1 + auth 10 + posts 4 + posts-extra 1 + events-admin 5）。

## v0.5 半结构化社区源（v0.5.0）

继续补齐 RoadMap「多源异构」里的半结构化来源（数据源 13 → **16 个**）：

- **GitHub awesome-hackathon 类列表**（`awesomehackathon`，0.62）：`src/lib/ingest/sources/awesomehackathon.ts`。读取社区维护的 HackHQ `.github/scripts/listings.json`（结构化 JSON，80 条活跃）与 Hackathon Radar / HackTrack-EU / Awesome Egypt Tech Events 的 README Markdown 事件表（raw.githubusercontent.com，每列表一次请求）。带英文日期区间解析、非赛事（课程/招聘/训练营）与「永久开放」占位窗口过滤。本轮新增/合并 500+ 条（534 fetched）。
- **高校官网通知公告**（`university`，0.86）：`src/lib/ingest/sources/university.ts`。读取哈工大「今日哈工大」、中科大、上海交大的通知列表，按标题筛选「大赛 / 竞赛 / 挑战赛」通知，抓取通知正文后用共享抽取器解析全国赛时间与报名截止（例：中国高校智能机器人创意大赛 2027-06-15 → 06-17，报名截止 2027-03-01，哈尔滨）。部分 .edu.cn 站点有反爬（403），对需要的站点使用浏览器 UA。
- **掘金 / 微信公众号文章**（`articles`，0.55）：`src/lib/ingest/sources/articles.ts`。掘金走公开搜索接口（12 组关键词）+ 帖子详情页正文抓取；公众号仅对索引里已出现的 `mp.weixin.qq.com` 链接做文本抽取（og:title / og:description / `content_noencode` 解码正文）。**即刻没有公开检索接口，未接入**；公众号无全站搜索（搜狗微信反爬）。
- **共享文章抽取器** `src/lib/ingest/articleExtract.ts`：从标题 / 摘要 / 正文中识别赛事标题（排除回顾 / 获奖名单 / 放假通知）、中文日期（`2027年3月1日`、`2027-03-01`、`3月1日` 无年份）、日期区间（`2027年1月22日-24日`、`6月15-17日`）、报名截止、线上/线下、城市（标题中的目的地城市优先，如「要来上海了」）、奖金与费用；要求至少一个活动日期或截止日期，且不早于发布日期。
- **测试**：`npm test` 现为 **82 个测试**（新增 articleExtract / awesome-list 日期解析 / 通知链接筛选 / 公众号解析 等 7 个）。

## CI / CD

| 工作流 | 触发 | 内容 |
| --- | --- | --- |
| `.github/workflows/ci.yml` | push / PR | Node 24：`npm ci` → typecheck → test → build；随后 Docker 构建并起容器做健康检查 |
| `.github/workflows/release.yml` | push tag `v*` | 再次校验后，自动创建 GitHub Release（生成 release notes），并构建推送镜像到 GHCR（`ghcr.io/<owner>/hackdex:<version>`、`<major>.<minor>`、`sha-`） |

本地 Docker：

```bash
docker build -t hackdex .
docker run -d -p 3000:3000 -v hackdex-data:/app/data hackdex
# 首次需要数据：宿主机执行 npm run ingest 后把 data/hackdex.db 复制进卷
```

镜像为 Next.js standalone 输出（`node server.js`），数据卷挂载在 `/app/data`。

---

## License

[MIT](./LICENSE) © 2026 HackDex Contributors

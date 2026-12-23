import Link from "next/link";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { getEventDetail, relatedEvents, resolveMergedSlug, type EventDetailView, type SourceRecordView } from "@/lib/search";
import { categoryLabel, ELIGIBILITY_LABELS, type EligibilityKey } from "@/lib/taxonomy";
import { Cover } from "@/components/Cover";
import { EventCard, StatusChip } from "@/components/EventCard";
import { cn, deadlineHint, feeLabel, formatBeijing, formatCny, formatDateRangeZh, formatDateZh, hostOf, modeLabel, statusLabel } from "@/lib/format";
import { changesForEvent, changeFieldLabel, changeSummary } from "@/lib/changes";
import { ClaimButtons } from "./ClaimButtons";
import { FavoriteButton } from "@/components/FavoriteButton";
import { RecordView } from "@/components/RecordView";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const db = getDb();
  const ev = getEventDetail(db, slug);
  if (!ev) return { title: "赛事不存在" };
  const date = formatDateRangeZh(ev.start_date, ev.end_date);
  const place = ev.mode === "online" ? "线上" : ev.city || ev.country || "";
  const title = `${ev.title} · ${date}${place ? ` · ${place}` : ""}`;
  const descParts: string[] = [];
  if (ev.organizer) descParts.push(`主办方：${ev.organizer}`);
  if (ev.start_date) descParts.push(`时间：${date}`);
  if (ev.reg_deadline) descParts.push(`报名截止：${formatDateZh(ev.reg_deadline.slice(0, 10))}`);
  if (ev.prize_cny && ev.prize_cny > 0) descParts.push(`奖金：约 ¥${formatCny(ev.prize_cny)}`);
  const desc = ev.summary || `${ev.title}，${descParts.join("，")}。查看报名方式、来源与核验时间。`;
  return {
    title,
    description: desc.slice(0, 160),
    alternates: { canonical: `/events/${ev.slug}` },
    openGraph: { title: `${ev.title} · HackDex`, description: desc.slice(0, 200), images: ev.cover_image ? [ev.cover_image] : undefined },
  };
}

const CONFIDENCE_LABEL = (c: number | undefined): string => {
  if (c === undefined) return "";
  if (c >= 0.8) return "高";
  if (c >= 0.5) return "中";
  return "低";
};

/** Every field shows which source it came from, plus the weighted confidence on hover. */
function Row({ label, children, source, confidence }: { label: string; children: React.ReactNode; source?: string | null; confidence?: number }) {
  const hasContent = children !== null && children !== undefined && children !== false && children !== "";
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 border-b border-line/70 py-2.5 last:border-b-0 sm:grid-cols-[120px_minmax(0,1fr)]">
      <dt className="text-[12.5px] text-faint">{label}</dt>
      <dd className="min-w-0 text-[14px] leading-relaxed text-ink">
        {hasContent ? children : <span className="text-faint">未注明</span>}
        {source ? (
          <span
            className="ml-2 inline-flex items-center gap-1 rounded bg-ink-soft px-1.5 py-px align-middle font-mono text-[10.5px] text-muted"
            title={`该字段来自 ${source}，可信度${CONFIDENCE_LABEL(confidence)}${confidence ? `（${Math.round(confidence * 100)}%）` : ""}`}
          >
            <span className="h-1 w-1 rounded-full bg-faint" aria-hidden />
            {source}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function fmtDateOrNull(iso: string | null): string {
  if (!iso) return "";
  if (/T23:59:59/.test(iso) || /T00:00:00/.test(iso)) return formatDateZh(iso.slice(0, 10));
  return formatBeijing(iso, true);
}

export default async function EventDetailPage({ params }: Props) {
  const { slug } = await params;
  const db = getDb();
  const ev = getEventDetail(db, slug);
  if (!ev) {
    // Merged slugs permanently redirect to the canonical event.
    const target = resolveMergedSlug(db, slug);
    if (target) permanentRedirect(`/events/${target}`);
    notFound();
  }
  if (ev.merged_into || !ev.is_active) {
    notFound();
  }

  const related = relatedEvents(db, ev, 4);
  const recentChanges = changesForEvent(db, ev.id, 5);
  const sourceNames = Object.fromEntries(ev.sourceRecords.map((s) => [s.sourceId, s.sourceName]));
  const fs_ = ev.fieldSources;
  const fc_ = ev.fieldConfidence;
  const hint = deadlineHint(ev.days_left, ev.status);
  const isHttp = (u: string | null | undefined): boolean => !!u && /^https?:\/\//i.test(u);
  const applyUrl = isHttp(ev.apply_url) ? ev.apply_url! : isHttp(ev.official_url) ? ev.official_url! : null;
  const officialUrl = isHttp(ev.official_url) ? ev.official_url! : applyUrl;
  const staleDays = ev.last_verified_at ? Math.floor((Date.now() - Date.parse(ev.last_verified_at)) / 86_400_000) : null;
  const isStale = staleDays !== null && staleDays > 14;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
      {/* Breadcrumb */}
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        <span aria-hidden>/</span>
        {ev.categories[0] ? (
          <>
            <Link href={`/?category=${ev.categories[0]}`} className="hover:text-ink">{categoryLabel(ev.categories[0]).zh}</Link>
            <span aria-hidden>/</span>
          </>
        ) : null}
        <span className="truncate text-muted">{ev.title}</span>
      </nav>

      {/* Header */}
      <header className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={ev.status} daysLeft={ev.days_left} />
            {hint && ev.status !== "closing_soon" ? <span className="text-[13px] font-medium text-muted">{hint}</span> : null}
            {ev.source_count > 1 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-soft px-2.5 py-1 text-[12px] font-semibold text-green">
                {ev.source_count} 个来源交叉印证
              </span>
            ) : null}
            <FavoriteButton eventId={ev.id} variant="chip" />
          </div>
          <RecordView eventId={ev.id} />
          <h1 className="mt-3 text-[26px] font-bold leading-[1.2] tracking-[-0.025em] sm:text-[34px]">{ev.title}</h1>
          {ev.title_alt ? <p className="mt-1.5 text-[15px] text-muted">{ev.title_alt}</p> : null}

          <div className="mt-4 flex flex-wrap gap-1.5">
            {ev.categories.map((c) => {
              const cat = categoryLabel(c);
              return (
                <Link key={c} href={`/?category=${c}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12.5px] font-medium text-ink hover:border-ink">
                  <span className="h-2 w-2 rounded-full" style={{ background: cat.color }} aria-hidden />
                  {cat.zh}
                </Link>
              );
            })}
            {ev.tags.filter((t) => !/^hacker(trip|weekly|com)/i.test(t) && !/^unstop$/i.test(t)).slice(0, 6).map((t) => (
              <span key={t} className="rounded-full bg-ink-soft px-2.5 py-1 text-[12px] text-muted">#{t}</span>
            ))}
          </div>

          {/* Key facts */}
          <dl className="mt-5 grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="活动时间" value={formatDateRangeZh(ev.start_date, ev.end_date)} sub={ev.end_date && ev.start_date && ev.end_date !== ev.start_date ? "共 " + (Math.round((Date.parse(ev.end_date) - Date.parse(ev.start_date)) / 86400000) + 1) + " 天" : null} />
            <Fact
              label={ev.deadline_kind === "submission" ? "作品提交截止" : "报名截止"}
              value={ev.reg_deadline ? fmtDateOrNull(ev.reg_deadline) : ev.start_date ? "以官网为准" : "时间待定"}
              sub={ev.reg_deadline && ev.days_left !== null && ev.days_left >= 0 && (ev.status === "open" || ev.status === "closing_soon") ? `还剩 ${ev.days_left} 天` : ev.reg_deadline ? "北京时间" : null}
              accent={ev.status === "closing_soon"}
            />
            <Fact label="参与形式" value={modeLabel(ev.mode)} sub={ev.mode !== "online" ? [ev.city, ev.country].filter(Boolean).join(" · ") || null : "全球线上"} />
            <Fact
              label="奖金"
              value={ev.prize_cny && ev.prize_cny > 0 ? `约 ¥${formatCny(ev.prize_cny)}` : ev.prize_raw ? "见说明" : "未公布"}
              sub={ev.prize_raw && ev.prize_cny && ev.prize_cny > 0 ? ev.prize_raw.slice(0, 26) : null}
              mono
            />
          </dl>
        </div>

        {/* Action panel */}
        <aside className="flex flex-col gap-3">
          <Cover src={ev.cover_image} seed={ev.categories[0] ?? ev.title} label={ev.organizer ?? "HD"} className="h-[150px] rounded-card border border-line" size="md" />
          <div className="rounded-card border border-line bg-surface p-4">
            {applyUrl ? (
              <a href={applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-accent">
                前往官方报名 / 详情
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 17 17 7M9 7h8v8" /></svg>
              </a>
            ) : (
              <div className="flex h-11 items-center justify-center rounded-xl border border-dashed border-line-strong text-[13px] text-muted">暂无可用链接</div>
            )}
            <p className="mt-2 text-center text-[11.5px] leading-relaxed text-faint">
              {applyUrl ? <>跳转到 <span className="font-mono">{hostOf(applyUrl)}</span>（{sourceNames[fs_.apply_url ?? fs_.official_url ?? ""] ?? "来源站"}）</> : "报名入口尚未核实"}
            </p>
            {ev.status === "ended" || ev.status === "closed" ? (
              <p className="mt-2 rounded-lg bg-ink-soft px-2.5 py-2 text-[12px] text-muted">该赛事报名已截止 / 已结束，链接可能失效，请以主办方页面为准。</p>
            ) : null}
            <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[12px] text-muted">
              <span>最近核验</span>
              <span className="flex items-center gap-1.5 font-mono">
                {ev.last_verified_at ? formatBeijing(ev.last_verified_at, true) : "—"}
                {isStale ? <span className="rounded bg-amber-soft px-1.5 py-px text-[10.5px] font-semibold text-amber" title={`已 ${staleDays} 天未核验`}>待核验</span> : null}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[12px] text-muted">
              <span>信息完整度</span>
              <span className="font-mono">{ev.quality_score ?? "—"} / 100</span>
            </div>
            {ev.link_status === "dead" ? (
              <p className="mt-2 rounded-lg bg-accent-soft px-2.5 py-1.5 text-[12px] text-accent">官方链接最近一次检测无法访问，可能已下线或改址。</p>
            ) : null}
          </div>
        </aside>
      </header>

      {/* Body */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {/* Community entry links */}
          <div className="flex flex-wrap gap-2">
            <Link href={`/events/${ev.slug}/team`} className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-ink">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="9" cy="8" r="3.2" /><path d="M2.8 20c.5-3.2 3-5 6.2-5s5.7 1.8 6.2 5M16 5.2a3.2 3.2 0 0 1 0 6.3M21.2 20c-.3-2.2-1.5-3.8-3.4-4.6" /></svg>
              找队友 · 组队帖
            </Link>
            <Link href={`/events/${ev.slug}/projects`} className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-ink">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
              作品展示
            </Link>
          </div>

          {/* Fields with provenance */}
          <section>
            <h2 className="mb-2 flex items-center gap-2 text-[17px] font-bold">
              赛事信息
              <span className="text-[12px] font-normal text-faint">每个字段标注了它来自哪个来源</span>
            </h2>
            <dl className="rounded-card border border-line bg-surface px-4 py-1 sm:px-5">
              <Row label="主办方" source={sourceNames[fs_.organizer]} confidence={fc_.organizer}>
                {ev.organizer ? ev.organizer : <span className="text-faint">来源未注明</span>}
              </Row>
              <Row label="活动时间" source={sourceNames[fs_.start_date]} confidence={fc_.start_date}>{(ev.start_date || ev.end_date) ? formatDateRangeZh(ev.start_date, ev.end_date) : <span className="text-faint">时间待定</span>}</Row>
              <Row label={ev.deadline_kind === "submission" ? "提交截止" : "报名截止"} source={sourceNames[fs_.reg_deadline]} confidence={fc_.reg_deadline}>
                {ev.reg_deadline ? (
                  <>
                    {fmtDateOrNull(ev.reg_deadline)}
                    <span className="ml-2 text-[12px] text-faint">北京时间 · {ev.deadline_kind === "submission" ? "作品提交截止" : ev.deadline_kind === "registration" ? "报名截止" : "截止时间"}</span>
                  </>
                ) : (
                  <span className="text-faint">来源未公布报名截止时间，请以主办方为准</span>
                )}
              </Row>
              <Row label="参与形式" source={sourceNames[fs_.mode]}>
                {modeLabel(ev.mode)}
              </Row>
              <Row label="地点" source={sourceNames[fs_.geo]} confidence={fc_.geo}>
                {(() => {
                  const place = ev.mode === "online" ? "线上，不限地区" : [ev.city, ev.country].filter(Boolean).join("，");
                  // Show the venue text only when it adds information beyond the city/country.
                  const venueAddsInfo = !!ev.venue && ev.venue.length > 2 && !(ev.city && ev.venue.includes(ev.city)) && !/线上|online|全球/i.test(ev.venue);
                  if (ev.mode === "online") return "线上，不限地区";
                  if (!place && !venueAddsInfo) return "地点未注明（待公布）";
                  return (
                    <>
                      {place || "地点待公布"}
                      {venueAddsInfo ? <span className="text-muted"> · {ev.venue}</span> : null}
                      {ev.lat !== null && ev.lng !== null ? <span className="ml-2 font-mono text-[11px] text-faint">{ev.lat.toFixed(2)}, {ev.lng.toFixed(2)}</span> : null}
                    </>
                  );
                })()}
              </Row>
              <Row label="奖金" source={sourceNames[fs_.prize]} confidence={fc_.prize}>
                {ev.prize_raw || (ev.prize_cny && ev.prize_cny > 0) ? (
                  <>
                    {ev.prize_raw ?? "—"}
                    {ev.prize_cny && ev.prize_cny > 0 ? (
                      <span className="ml-2 text-[13px] font-semibold">
                        折合约 ¥{formatCny(ev.prize_cny)}
                        {ev.prize_currency && ev.prize_currency !== "CNY" ? <span className="ml-1 font-mono text-[11px] font-normal text-faint">按 {ev.prize_currency} 估算</span> : null}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-faint">未公布奖金信息</span>
                )}
              </Row>
              <Row label="参赛资格" source={sourceNames[fs_.eligibility_raw]} confidence={fc_.eligibility_raw}>
                {ev.eligibility.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {ev.eligibility.map((k) => (
                      <span key={k} className="rounded-md bg-ink-soft px-2 py-0.5 text-[12.5px] font-medium">{ELIGIBILITY_LABELS[k as EligibilityKey]?.zh ?? k}</span>
                    ))}
                  </span>
                ) : null}
                {ev.eligibility_raw ? <div className="mt-1 text-[13px] text-muted">{ev.eligibility_raw}</div> : null}
                {ev.eligibility.length === 0 && !ev.eligibility_raw ? <span className="text-faint">未注明</span> : null}
              </Row>
              <Row label="队伍规模" source={sourceNames[fs_.team]} confidence={fc_.team}>
                {ev.team_min || ev.team_max ? (
                  <>
                    {ev.team_min === ev.team_max ? `${ev.team_min} 人` : `${ev.team_min ?? 1}–${ev.team_max ?? "?"} 人 / 队`}
                    {ev.team_raw ? <span className="text-muted"> · {ev.team_raw}</span> : null}
                  </>
                ) : (
                  <span className="text-faint">未注明</span>
                )}
              </Row>
              <Row label="报名费用" source={sourceNames[fs_.fee ?? fs_.cost]} confidence={fc_.cost}>
                {(() => {
                  const f = feeLabel(ev);
                  if (f.kind === "free") return <span><span className="font-semibold text-green">免费参加</span>{ev.fee_evidence ? <span className="text-muted"> · 依据：{ev.fee_evidence}</span> : null}</span>;
                  if (f.kind === "paid") return (
                    <span>
                      <span className="font-semibold text-amber">{f.text}</span>
                      {ev.fee_amount !== null && ev.fee_currency ? <span className="ml-1.5 text-[12px] text-faint">原币 {ev.fee_currency} {ev.fee_amount}{ev.fee_per_team ? " / 队" : " / 人"}</span> : null}
                      {ev.fee_evidence ? <div className="mt-1 text-[13px] text-muted">原文：{ev.fee_evidence}</div> : null}
                    </span>
                  );
                  return <span className="text-faint">来源页面未注明报名费用，请以官网为准</span>;
                })()}
                {ev.fee_raw ? <div className="mt-1 text-[13px] text-muted">{ev.fee_raw}</div> : null}
              </Row>
              <Row label="报名人数" source={sourceNames[fs_.participants]}>
                {ev.participants_count ? <span className="font-mono">{ev.participants_count.toLocaleString("en-US")}</span> : <span className="text-faint">未公布</span>}
              </Row>
              <Row label="官方链接">
                {officialUrl ? (
                  <a href={officialUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline decoration-accent/30 hover:decoration-accent">{officialUrl}</a>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </Row>
            </dl>
          </section>

          {/* Description */}
          {ev.description ? (
            <section>
              <h2 className="mb-2 text-[17px] font-bold">赛事简介</h2>
              <div className="whitespace-pre-line rounded-card border border-line bg-surface p-5 text-[14px] leading-[1.75] text-ink/90">
                {ev.description.length > 1800 ? ev.description.slice(0, 1800) + "…" : ev.description}
              </div>
              <p className="mt-2 text-[12px] text-faint">简介来自来源页面摘要，完整信息与最新变动请以官方页面为准。</p>
            </section>
          ) : null}

          {/* Organizer claim & corrections */}
          <section>
            <ClaimButtons eventId={ev.id} slug={ev.slug} />
          </section>

          {/* Sources & cross-check */}
          <section id="sources">
            <h2 className="mb-2 flex items-center gap-2 text-[17px] font-bold">
              来源与交叉核验
              <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{ev.sourceRecords.length}</span>
            </h2>
            <p className="mb-3 text-[13px] text-muted">
              本条目已合并 {ev.sourceRecords.length} 个来源的记录。字段冲突时按来源可信度加权取值，并保留各来源原始说法供核对。
            </p>
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-paper/70 text-[12px] text-faint">
                    <th className="px-3 py-2.5 font-medium">来源</th>
                    <th className="px-3 py-2.5 font-medium">原始标题</th>
                    <th className="px-3 py-2.5 font-medium">该来源的日期 / 截止 / 奖金</th>
                    <th className="px-3 py-2.5 font-medium">地点 / 形式</th>
                    <th className="px-3 py-2.5 font-medium">最近采集</th>
                  </tr>
                </thead>
                <tbody>
                  {ev.sourceRecords.map((s) => (
                    <SourceRow key={s.sourceId} s={s} isMain={(fs_.title ?? "") === s.sourceId} />
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2.5 text-[12px] leading-relaxed text-faint">
              可信度权重：数字越高，表示该来源是赛事的官方托管地或一手发布渠道。自动合并只在高置信度时发生；低于阈值的疑似重复会进入人工队列。
            </p>
          </section>

          {/* Recent changes recorded by the ingest pipeline */}
          {recentChanges.length > 0 ? (
            <section id="changes">
              <h2 className="mb-2 flex items-center gap-2 text-[17px] font-bold">
                最近变动
                <span className="rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px]">{recentChanges.length}</span>
              </h2>
              <ul className="rounded-card border border-line bg-surface px-4 py-1 sm:px-5">
                {recentChanges.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-line/70 py-2 text-[13px] last:border-b-0">
                    <span className="w-[84px] shrink-0 font-mono text-[11.5px] text-faint">{formatBeijing(c.created_at)}</span>
                    <span className="rounded bg-accent-soft px-1.5 py-px text-[11.5px] font-semibold text-accent">{changeFieldLabel(c.field)}</span>
                    <span className="min-w-0 break-words text-ink/90">{changeSummary(c)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-faint">
                以上为采集流程比对上次收录结果自动记录的字段变动，可通过 <a href="/api/feeds/changes" className="text-accent hover:underline">变更 RSS</a> 订阅。
              </p>
            </section>
          ) : null}
        </div>

        {/* Right rail */}
        <aside className="space-y-5">
          <div className="rounded-card border border-line bg-surface p-4">
            <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">数据质量</div>
            <QualityMeter score={ev.quality_score ?? 0} />
            <ul className="mt-3 space-y-1.5 text-[12.5px] text-muted">
              <li className="flex justify-between"><span>来源数量</span><span className="font-mono text-ink">{ev.sourceRecords.length}</span></li>
              <li className="flex justify-between"><span>最高来源权重</span><span className="font-mono text-ink">{Math.round((ev.trust_score ?? 0) * 100)}%</span></li>
              <li className="flex justify-between"><span>最后核验</span><span className="font-mono text-ink">{ev.last_verified_at ? formatBeijing(ev.last_verified_at) : "—"}</span></li>
              <li className="flex justify-between"><span>收录编号</span><span className="font-mono text-ink">#{ev.id}</span></li>
            </ul>
          </div>

          <div className="rounded-card border border-line bg-surface p-4">
            <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">报名前核对清单</div>
            <ul className="space-y-2 text-[12.5px] leading-relaxed text-muted">
              {[
                "报名是否仍开放（聚合页存在 ≠ 还能报名）",
                "截止日期与时间、时区，勿与活动日期混淆",
                "参赛资格：学生 / 职场 / 年龄 / 地区限制",
                "团队人数上限、费用、差旅支持",
                "作品 IP 与公开展示条款",
                "提交要求：Demo、文档、现场答辩",
                "评审标准与奖金口径（现金 / 实物 / 投资）",
              ].map((t) => (
                <li key={t} className="flex gap-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          {officialUrl ? (
            <div className="rounded-card border border-line bg-surface p-4">
              <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">原始页面</div>
              <ul className="space-y-2">
                {ev.sourceRecords.map((s) => (
                  <li key={s.sourceId}>
                    <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-[13px] hover:bg-ink-soft">
                      <span className="font-medium">{s.sourceName}</span>
                      <span className="truncate font-mono text-[11px] text-faint">{hostOf(s.sourceUrl)} ↗</span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-2 px-1.5 text-[11.5px] text-faint">发现信息有误？欢迎通过「提交赛事」页反馈，或直接核对原始页面。</p>
            </div>
          ) : null}
        </aside>
      </div>

      {/* Related */}
      {related.length > 0 ? (
        <section className="mt-12">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="text-[19px] font-bold tracking-[-0.01em]">相关赛事</h2>
            {ev.categories[0] ? (
              <Link href={`/?category=${ev.categories[0]}&sort=deadline`} className="text-[13px] font-medium text-muted hover:text-accent">
                查看更多 {categoryLabel(ev.categories[0]).zh} 赛事 →
              </Link>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {related.map((r) => (
              <EventCard key={r.id} e={r} />
            ))}
          </div>
        </section>
      ) : null}

      {/* JSON-LD */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(buildJsonLd(ev, officialUrl)).replace(/</g, "\\u003c"),
        }}
      />
      {ev.sourceRecords.length === 0 ? <span className="sr-only">.</span> : null}
    </div>
  );
}

function Fact({ label, value, sub, accent = false, mono = false }: { label: string; value: string; sub?: string | null; accent?: boolean; mono?: boolean }) {
  return (
    <div className={cn("bg-surface px-4 py-3.5", accent && "bg-accent-soft/70")}>
      <dt className="text-[11.5px] font-medium text-faint">{label}</dt>
      <dd className={cn("mt-1 text-[15.5px] font-semibold leading-snug tracking-[-0.01em]", accent ? "text-accent" : "text-ink", mono && "font-mono text-[15px]")}>{value}</dd>
      {sub ? <dd className={cn("mt-0.5 truncate text-[12px]", accent ? "text-accent/80" : "text-muted")}>{sub}</dd> : null}
    </div>
  );
}

function QualityMeter({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  // Same-ramp track: light step of the accent hue behind the fill.
  const tone = clamped >= 80 ? "var(--color-green)" : clamped >= 55 ? "var(--color-blue)" : "var(--color-amber)";
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[26px] font-bold leading-none tracking-[-0.02em]">{clamped}</span>
        <span className="text-[12px] text-faint">/ 100</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full" style={{ background: "#ecebe5" }}>
        <div className="h-full rounded-full" style={{ width: `${clamped}%`, background: tone }} />
      </div>
      <p className="mt-1.5 text-[11.5px] text-faint">由字段完整度、来源数量与来源可信度综合计算</p>
    </div>
  );
}

function SourceRow({ s, isMain }: { s: SourceRecordView; isMain: boolean }) {
  const fmt = (iso: string | null): string => {
    if (!iso) return "—";
    if (/T23:59:59/.test(iso) || /T00:00:00/.test(iso)) return formatDateZh(iso.slice(0, 10));
    return formatBeijing(iso, true);
  };
  return (
    <tr className={cn("border-b border-line/70 align-top last:border-b-0", isMain && "bg-green-soft/25")}>
      <td className="px-3 py-2.5">
        <div className="flex items-center gap-1.5 font-semibold">
          {s.sourceName}
          {isMain ? <span className="rounded bg-green-soft px-1.5 py-px text-[10.5px] font-semibold text-green">主来源</span> : null}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-faint">权重 {Math.round(s.trustWeight * 100)}%</div>
      </td>
      <td className="max-w-[220px] px-3 py-2.5">
        <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="line-clamp-2 hover:text-accent hover:underline">{s.title}</a>
      </td>
      <td className="px-3 py-2.5 text-[12.5px]">
        <div>{s.startDate ?? "—"}{s.endDate && s.endDate !== s.startDate ? ` → ${s.endDate}` : ""}</div>
        {s.regDeadline ? <div className="text-muted">截止 {fmt(s.regDeadline)}</div> : null}
        {s.prizeRaw ? (
          <div className="mt-1.5 text-[12px] text-muted">
            <span className="text-faint">奖金：</span>
            {s.prizeRaw}
            {s.prizeCny && s.prizeCny > 0 ? <span className="ml-1 font-mono text-[11px] font-semibold text-ink">≈¥{formatCny(s.prizeCny)}</span> : null}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2.5 text-[12.5px]">
        <div>{modeLabel(s.mode)}</div>
        {s.city || s.country ? <div className="text-muted">{[s.city, s.country].filter(Boolean).join("，")}</div> : null}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11.5px] text-muted">{formatBeijing(s.lastSeenAt, true)}</td>
    </tr>
  );
}

function buildJsonLd(ev: EventDetailView, url: string | null) {
  const place = ev.mode === "online"
    ? { "@type": "VirtualLocation", url: url ?? undefined }
    : ev.city || ev.country
      ? { "@type": "Place", name: ev.venue ?? [ev.city, ev.country].filter(Boolean).join(", "), address: { "@type": "PostalAddress", addressLocality: ev.city ?? undefined, addressCountry: ev.country ?? undefined } }
      : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: ev.title,
    description: (ev.summary ?? ev.description ?? ev.title).slice(0, 300),
    startDate: ev.start_date ?? undefined,
    endDate: ev.end_date ?? undefined,
    eventAttendanceMode: ev.mode === "online" ? "https://schema.org/OnlineEventAttendanceMode" : ev.mode === "hybrid" ? "https://schema.org/MixedEventAttendanceMode" : "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: ev.status === "ended" || ev.status === "closed" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    location: place,
    image: ev.cover_image ?? undefined,
    url: `https://hackdex.local/events/${ev.slug}`,
    organizer: ev.organizer ? { "@type": "Organization", name: ev.organizer } : undefined,
    offers: ev.apply_url
      ? { "@type": "Offer", url: ev.apply_url, availability: ev.status === "ended" || ev.status === "closed" ? "https://schema.org/SoldOut" : "https://schema.org/InStock", validThrough: ev.reg_deadline ?? undefined, price: ev.cost === "free" ? "0" : undefined, priceCurrency: ev.cost === "free" ? "CNY" : undefined }
      : undefined,
  };
}

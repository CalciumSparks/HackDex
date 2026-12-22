import Link from "next/link";
import type { EventView } from "@/lib/types";
import { EventCard } from "./EventCard";
import { Pagination } from "./Pagination";

/** Breadcrumb + H1 + intro + event grid + pagination, shared by /cities, /topics, /countries. */
export function LandingShell({
  kicker,
  title,
  count,
  intro,
  crumbs,
  events,
  sp,
  basePath,
  page,
  pages,
  children,
  afterGrid,
}: {
  kicker: string;
  title: React.ReactNode;
  count: number;
  intro: React.ReactNode;
  crumbs: { href: string; label: string }[];
  events: EventView[];
  sp: Record<string, string | string[] | undefined>;
  basePath: string;
  page: number;
  pages: number;
  /** Small stat chips row under the intro. */
  children?: React.ReactNode;
  /** Related links / notes below the grid. */
  afterGrid?: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6">
      <nav aria-label="面包屑" className="flex flex-wrap items-center gap-1.5 pt-5 text-[12.5px] text-faint">
        <Link href="/" className="hover:text-ink">发现</Link>
        {crumbs.map((c) => (
          <span key={c.href} className="flex items-center gap-1.5">
            <span aria-hidden>/</span>
            <Link href={c.href} className="hover:text-ink">{c.label}</Link>
          </span>
        ))}
      </nav>

      <header className="border-b border-line pb-6 pt-4">
        <div className="font-mono text-[11.5px] font-semibold uppercase tracking-[0.18em] text-accent">{kicker}</div>
        <h1 className="mt-2 max-w-4xl text-[28px] font-bold leading-[1.18] tracking-[-0.03em] sm:text-[38px]">{title}</h1>
        <p className="mt-3 max-w-3xl text-[14.5px] leading-relaxed text-muted">{intro}</p>
        {children ? <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div> : null}
      </header>

      {events.length === 0 ? (
        <div className="mt-8 rounded-card border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
          <h2 className="text-[17px] font-bold">这里暂时没有正在报名的赛事</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-muted">可能需要换个时间再看，或浏览其它方向的赛事。</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/" className="rounded-xl bg-ink px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent">查看全部可报名赛事</Link>
            <Link href="/calendar" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13px] font-semibold hover:border-ink">看日历</Link>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-bold tracking-[-0.01em]">
              正在报名 / 即将开始 <span className="ml-1 rounded-full bg-ink-soft px-2 py-0.5 font-mono text-[12px] font-semibold">{count}</span>
            </h2>
            <span className="text-[12px] text-faint">按报名截止时间排序 · 实时状态</span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {events.map((e) => (
              <EventCard key={e.id} e={e} />
            ))}
          </div>
          <Pagination sp={sp} page={page} pages={pages} basePath={basePath} />
        </>
      )}

      {afterGrid}
    </div>
  );
}

export function StatChip({ label, value }: { label: string; value: string | number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12.5px] text-muted">
      {label} <span className="font-mono font-semibold text-ink">{value}</span>
    </span>
  );
}

export function LinkChips({ title, links }: { title: string; links: { href: string; label: string; hint?: string }[] }) {
  if (links.length === 0) return null;
  return (
    <section className="mt-10 rounded-card border border-line bg-surface p-4 sm:p-5">
      <h3 className="text-[14.5px] font-bold">{title}</h3>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 text-[12.5px] font-medium text-ink transition-colors hover:border-ink">
            {l.label}
            {l.hint ? <span className="font-mono text-[11px] text-faint">{l.hint}</span> : null}
          </Link>
        ))}
      </div>
    </section>
  );
}

/** JSON-LD ItemList + BreadcrumbList helper. */
export function LandingJsonLd({
  baseUrl,
  name,
  description,
  items,
  crumbs,
}: {
  baseUrl: string;
  name: string;
  description: string;
  items: EventView[];
  crumbs: { href: string; label: string }[];
}) {
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name,
        description,
        url: baseUrl,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: items.length,
          itemListElement: items.map((e, i) => ({
            "@type": "ListItem",
            position: i + 1,
            item: {
              "@type": "Event",
              name: e.title,
              startDate: e.start_date ?? undefined,
              endDate: e.end_date ?? undefined,
              eventAttendanceMode: e.mode === "online" ? "https://schema.org/OnlineEventAttendanceMode" : e.mode === "hybrid" ? "https://schema.org/MixedEventAttendanceMode" : "https://schema.org/OfflineEventAttendanceMode",
              location: e.mode === "online" ? { "@type": "VirtualLocation" } : { "@type": "Place", name: e.venue ?? ([e.city, e.country].filter(Boolean).join(", ") || undefined) },
              url: `/events/${e.slug}`,
            },
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [{ href: "/", label: "发现" }, ...crumbs].map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.label, item: c.href })),
      },
    ],
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
  void baseUrl;
}

import Link from "next/link";
import type { SearchParamRecord } from "@/lib/url";

function pageHref(sp: SearchParamRecord, page: number, basePath = "/"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "page") continue;
    if (Array.isArray(v)) p.set(k, v.join(","));
    else p.set(k, v);
  }
  if (page > 1) p.set("page", String(page));
  const qs = p.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function Pagination({ sp, page, pages, basePath = "/" }: { sp: SearchParamRecord; page: number; pages: number; basePath?: string }) {
  if (pages <= 1) return null;
  const nums: (number | "…")[] = [];
  const push = (n: number | "…") => {
    if (nums[nums.length - 1] !== n) nums.push(n);
  };
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) push(i);
    else if (nums[nums.length - 1] !== "…") push("…");
  }
  return (
    <nav aria-label="分页" className="mt-8 flex items-center justify-center gap-1.5">
      {page > 1 ? (
        <Link href={pageHref(sp, page - 1, basePath)} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-medium hover:border-line-strong">
          上一页
        </Link>
      ) : (
        <span className="rounded-lg border border-line/60 px-3 py-1.5 text-[13px] text-faint">上一页</span>
      )}
      {nums.map((n, i) =>
        n === "…" ? (
          <span key={`gap-${i}`} className="px-1.5 text-faint">…</span>
        ) : (
          <Link
            key={n}
            href={pageHref(sp, n, basePath)}
            aria-current={n === page ? "page" : undefined}
            className={`min-w-[34px] rounded-lg border px-2.5 py-1.5 text-center font-mono text-[13px] ${
              n === page ? "border-ink bg-ink font-semibold text-white" : "border-line bg-surface hover:border-line-strong"
            }`}
          >
            {n}
          </Link>
        ),
      )}
      {page < pages ? (
        <Link href={pageHref(sp, page + 1, basePath)} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-medium hover:border-line-strong">
          下一页
        </Link>
      ) : (
        <span className="rounded-lg border border-line/60 px-3 py-1.5 text-[13px] text-faint">下一页</span>
      )}
    </nav>
  );
}

/** Active-filter chips with remove links + count. */
export function Chips({ chips, onClear }: { chips: { key: string; label: string; href: string }[]; onClear?: string }) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <Link
          key={c.key}
          href={c.href}
          scroll={false}
          className="group inline-flex items-center gap-1 rounded-full border border-ink/15 bg-ink-soft px-2.5 py-1 text-[12.5px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent"
        >
          {c.label}
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden className="opacity-50 group-hover:opacity-100">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
          <span className="sr-only">移除筛选</span>
        </Link>
      ))}
      {onClear ? (
        <Link href={onClear} scroll={false} className="ml-1 text-[12.5px] font-medium text-muted underline decoration-line-strong hover:text-accent">
          清空筛选
        </Link>
      ) : null}
    </div>
  );
}

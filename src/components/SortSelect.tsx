"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SORT_LABELS, type SortKey } from "@/lib/search";
import { SubscribeDialog } from "@/components/SubscribeDialog";

export function SortSelect({ value, basePath = "/" }: { value: string; basePath?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  return (
    <label className="inline-flex items-center gap-2 text-[13px] text-muted">
      <span className="hidden sm:inline">排序</span>
      <span className="relative">
        <select
          aria-label="排序方式"
          value={value in SORT_LABELS ? value : "relevance"}
          onChange={(e) => {
            const params = new URLSearchParams(sp.toString());
            if (e.target.value === "relevance") params.delete("sort");
            else params.set("sort", e.target.value);
            params.delete("page");
            const qs = params.toString();
            router.push(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
          }}
          className="h-[36px] appearance-none rounded-xl border border-line bg-surface pl-3 pr-8 text-[13px] font-medium text-ink outline-none transition-colors hover:border-line-strong focus:border-ink"
        >
          {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORT_LABELS[k]}
            </option>
          ))}
        </select>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
    </label>
  );
}

/**
 * Mobile filter drawer (below lg). A <details> sheet that closes itself whenever the
 * query string changes — i.e. as soon as a filter link is tapped.
 */
export function MobileFiltersToggle({ children, label = "筛选条件" }: { children: React.ReactNode; label?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  const sp = useSearchParams();
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname, sp]);
  return (
    <details ref={ref} className="relative lg:hidden">
      <summary className="inline-flex h-[36px] cursor-pointer list-none items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
        {label}
      </summary>
      <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
        <button
          type="button"
          aria-label="关闭筛选"
          className="absolute inset-0 cursor-default bg-ink/40"
          onClick={() => {
            if (ref.current) ref.current.open = false;
          }}
        />
        <div className="relative z-10 max-h-[84vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-paper px-4 pb-8 pt-2 shadow-pop sm:max-w-md sm:rounded-2xl sm:pt-4">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <div className="mb-1 text-[15px] font-bold">{label}</div>
          {children}
        </div>
      </div>
    </details>
  );
}

/**
 * "订阅更新" button for the search toolbar.
 * Pass the page's resolved search params (`sp`); the dialog turns the current filters
 * (minus `page` / `size`) into a saved subscription and shows RSS / ICS / JSON / Atom links.
 */
export function SubscribeButton({
  sp,
  label = "订阅更新",
  className,
}: {
  sp: Record<string, string | string[] | undefined>;
  label?: string;
  className?: string;
}) {
  return <SubscribeDialog sp={sp} triggerLabel={label} className={className} />;
}

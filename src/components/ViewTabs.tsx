import Link from "next/link";
import type { SearchParamRecord } from "@/lib/url";

function buildHref(sp: SearchParamRecord, target: "list" | "calendar" | "map"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === "page" || k === "size") continue;
    if (Array.isArray(v)) p.set(k, v.join(","));
    else p.set(k, v);
  }
  const qs = p.toString();
  const path = target === "list" ? "/" : `/${target}`;
  return qs ? `${path}?${qs}` : path;
}

function TabIcon({ name }: { name: string }) {
  const common = { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "list")
    return (
      <svg {...common}>
        <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
      </svg>
    );
  if (name === "calendar")
    return (
      <svg {...common}>
        <rect x="3" y="5" width="18" height="16" rx="2.5" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.4" />
    </svg>
  );
}

export function ViewTabs({ sp, active }: { sp: SearchParamRecord; active: "list" | "calendar" | "map" }) {
  const tabs = [
    { key: "list", label: "列表" },
    { key: "calendar", label: "日历" },
    { key: "map", label: "地图" },
  ] as const;
  return (
    <div className="inline-flex items-center rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="视图切换">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={buildHref(sp, t.key)}
          role="tab"
          aria-selected={active === t.key}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors ${
            active === t.key ? "bg-ink text-white" : "text-muted hover:bg-ink-soft hover:text-ink"
          }`}
        >
          <TabIcon name={t.key} />
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export { buildHref as buildViewHref };

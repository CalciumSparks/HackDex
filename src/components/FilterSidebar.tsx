import Link from "next/link";
import type { Facets, FacetBucket, SearchQuery } from "@/lib/search";
import { paramFirst, paramList, toggleParam, setParam, clearParams, type SearchParamRecord } from "@/lib/url";
import { countryByCode } from "@/lib/geo";

function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border transition-colors ${
        on ? "border-ink bg-ink text-white" : "border-line-strong bg-surface text-transparent"
      }`}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7" />
      </svg>
    </span>
  );
}

function Group({
  title,
  children,
  defaultOpen = true,
  hint,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  hint?: string;
}) {
  return (
    <details open={defaultOpen} className="group border-b border-line py-3.5 last:border-b-0 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer select-none items-center justify-between text-[13px] font-semibold text-ink">
        <span>{title}</span>
        <span className="flex items-center gap-1.5">
          {hint ? <span className="font-mono text-[11px] font-normal text-faint">{hint}</span> : null}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="text-faint transition-transform group-open:rotate-180" aria-hidden>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="mt-2.5 space-y-0.5">{children}</div>
    </details>
  );
}

interface OptionProps {
  href: string;
  on: boolean;
  label: string;
  count: number;
  color?: string;
}

function CheckOption({ href, on, label, count, color }: OptionProps) {
  const zero = count === 0 && !on;
  if (zero) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md px-1.5 py-[5px] text-[13px] text-faint/70" aria-disabled>
        <span className="flex items-center gap-2">
          <Check on={false} />
          {color ? <span className="h-2 w-2 rounded-full opacity-40" style={{ background: color }} aria-hidden /> : null}
          {label}
        </span>
        <span className="font-mono text-[11px]">0</span>
      </div>
    );
  }
  return (
    <Link
      href={href}
      scroll={false}
      className={`flex items-center justify-between gap-2 rounded-md px-1.5 py-[5px] text-[13px] transition-colors ${
        on ? "bg-ink-soft font-semibold text-ink" : "text-ink/85 hover:bg-ink-soft/70"
      }`}
    >
      <span className="flex items-center gap-2">
        <Check on={on} />
        {color ? <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden /> : null}
        {label}
      </span>
      <span className={`font-mono text-[11px] ${on ? "text-ink" : "text-faint"}`}>{count}</span>
    </Link>
  );
}

function RadioOption({ href, on, label, count }: { href: string; on: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={`flex items-center justify-between gap-2 rounded-md px-1.5 py-[5px] text-[13px] transition-colors ${
        on ? "bg-accent-soft font-semibold text-accent" : "text-ink/85 hover:bg-ink-soft/70"
      }`}
    >
      <span>{label}</span>
      <span className={`font-mono text-[11px] ${on ? "text-accent" : "text-faint"}`}>{count}</span>
    </Link>
  );
}

/** Tiny magnitude bar: one hue for the whole list (emphasis on the selected row), never per-category color. */
function miniBar(count: number, max: number, active: boolean) {
  const width = max > 0 ? Math.max(4, Math.round((count / max) * 100)) : 0;
  return (
    <div className="mb-1 h-[3px] w-full overflow-hidden rounded-full bg-ink-soft" aria-hidden>
      <div className="h-full rounded-full" style={{ width: `${width}%`, background: active ? "var(--color-accent)" : "#b9b6ab" }} />
    </div>
  );
}

export function FilterSidebar({
  sp,
  query,
  facets,
}: {
  sp: SearchParamRecord;
  query: SearchQuery;
  facets: Facets;
}) {
  const toggle = (key: string, value: string) => toggleParam(sp, key, value, "/");
  const single = (key: string, value: string) => setParam(sp, key, value, "/");

  const maxCat = Math.max(1, ...facets.categories.map((b) => b.count));
  const maxSource = Math.max(1, ...facets.sources.map((b) => b.count));
  const selectedCountries = paramList(sp, "country");
  const selectedCities = paramList(sp, "city");
  const selectedContinents = paramList(sp, "continent");
  const closingVal = paramFirst(sp, "closing");
  const prizeVal = paramFirst(sp, "prize");

  // Countries relevant to the currently selected continents (or all, top 14).
  let countryBuckets = facets.countries;
  if (selectedContinents.length > 0) {
    countryBuckets = countryBuckets.filter((b) => {
      const c = countryByCode(b.key);
      return c ? selectedContinents.includes(c.continent) : false;
    });
  }
  const topCountries = [...countryBuckets].sort((a, b) => {
    const sa = selectedCountries.includes(a.key) ? 1 : 0;
    const sb = selectedCountries.includes(b.key) ? 1 : 0;
    return sb - sa || b.count - a.count;
  }).slice(0, 14);

  const hasAny = ["category", "mode", "status", "continent", "country", "city", "elig", "prize", "closing", "from", "to", "free", "source"].some(
    (k) => paramFirst(sp, k) !== "",
  );

  return (
    <aside className="flex flex-col">
      <div className="flex items-center justify-between pb-1">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">筛选条件</span>
        {hasAny ? (
          <Link href={sp.q ? `/?q=${encodeURIComponent(paramFirst(sp, "q"))}` : "/"} scroll={false} className="text-[12px] font-medium text-accent hover:underline">
            重置全部
          </Link>
        ) : null}
      </div>

      <Group title="报名状态" hint={query.scope !== "live" ? (query.scope === "ended" ? "已结束" : "含历史") : undefined}>
        {facets.statuses.map((b) => (
          <CheckOption
            key={b.key}
            href={toggle("status", b.key)}
            on={query.statuses.includes(b.key as never)}
            label={b.label}
            count={b.count}
          />
        ))}
      </Group>

      <Group title="参与形式">
        {facets.modes.map((b) => (
          <CheckOption key={b.key} href={toggle("mode", b.key)} on={query.modes.includes(b.key as never)} label={b.label} count={b.count} />
        ))}
      </Group>

      <Group title="赛道方向" hint={`${facets.categories.filter((b) => b.count > 0).length}`}>
        {facets.categories.map((b) => (
          <div key={b.key}>
            {miniBar(b.count, maxCat, query.categories.includes(b.key))}
            <CheckOption href={toggle("category", b.key)} on={query.categories.includes(b.key)} label={b.label} count={b.count} color={b.extra} />
          </div>
        ))}
      </Group>

      <Group title="报名截止">
        {facets.closing.map((b) => (
          <RadioOption
            key={b.key}
            href={closingVal === b.key ? clearParams(sp, ["closing"]) : single("closing", b.key)}
            on={closingVal === b.key}
            label={b.label}
            count={b.count}
          />
        ))}
        {facets.closing.length === 0 ? <p className="px-1.5 py-1 text-[12.5px] text-faint">当前筛选下暂无即将截止的活动</p> : null}
      </Group>

      <Group title="奖金（折合人民币）">
        {facets.prize.map((b) => (
          <RadioOption
            key={b.key}
            href={prizeVal === String((b as FacetBucket & { value?: number }).value ?? "") ? clearParams(sp, ["prize"]) : single("prize", String((b as FacetBucket & { value?: number }).value ?? 0))}
            on={prizeVal === String((b as FacetBucket & { value?: number }).value ?? "")}
            label={b.label}
            count={b.count}
          />
        ))}
      </Group>

      <Group title="报名费用">
        {facets.fee.map((b) => (
          <RadioOption
            key={b.key}
            href={query.fee === b.key ? clearParams(sp, ["fee"]) : single("fee", b.key)}
            on={query.fee === b.key}
            label={b.label}
            count={b.count}
          />
        ))}
        {facets.fee.length === 0 ? <p className="px-1.5 py-1 text-[12.5px] text-faint">当前筛选下暂无费用信息</p> : null}
      </Group>

      <Group title="参赛资格">
        {facets.eligibility.map((b) => (
          <CheckOption key={b.key} href={toggle("elig", b.key)} on={query.eligibility.includes(b.key)} label={b.label} count={b.count} />
        ))}
      </Group>

      <Group title="地区">
        <div className="mb-1.5 flex flex-wrap gap-1.5 px-1.5">
          {facets.continents.slice(0, 7).map((b) => {
            const on = selectedContinents.includes(b.key);
            return (
              <Link
                key={b.key}
                href={toggle("continent", b.key)}
                scroll={false}
                className={`rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition-colors ${
                  on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                {b.label} <span className="font-mono text-[10.5px] opacity-70">{b.count}</span>
              </Link>
            );
          })}
        </div>
        {topCountries.length > 0 ? (
          <div className="mt-1 space-y-0.5">
            {topCountries.map((b) => (
              <CheckOption key={b.key} href={toggle("country", b.key)} on={selectedCountries.includes(b.key)} label={b.label} count={b.count} />
            ))}
          </div>
        ) : null}
        {facets.cities.length > 0 ? (
          <div className="mt-2 border-t border-line/70 pt-2">
            <div className="px-1.5 pb-1 text-[11.5px] font-medium text-faint">城市</div>
            <div className="flex flex-wrap gap-1.5 px-1.5">
              {facets.cities.slice(0, 12).map((b) => {
                const on = selectedCities.includes(b.key);
                return (
                  <Link
                    key={b.key}
                    href={toggle("city", b.key)}
                    scroll={false}
                    className={`rounded-full border px-2 py-0.5 text-[12px] transition-colors ${
                      on ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    {b.label} <span className="font-mono text-[10.5px] opacity-70">{b.count}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ) : null}
      </Group>

      <Group title="数据来源" defaultOpen={false} hint={`${facets.sources.length}`}>
        {facets.sources.map((b) => (
          <div key={b.key}>
            {miniBar(b.count, maxSource, query.sources.includes(b.key))}
            <CheckOption href={toggle("source", b.key)} on={query.sources.includes(b.key)} label={b.label} count={b.count} />
          </div>
        ))}
      </Group>
    </aside>
  );
}

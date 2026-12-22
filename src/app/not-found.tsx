import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center px-4 py-24 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-ink text-accent">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12h4l2.5-6 3 12 2.3-6H19" />
        </svg>
      </div>
      <div className="mt-5 font-mono text-[12px] font-semibold uppercase tracking-[0.2em] text-faint">404</div>
      <h1 className="mt-1 text-[26px] font-bold tracking-[-0.02em]">这个赛事找不到了</h1>
      <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted">
        链接可能已经失效，或者该条目在去重合并后被归并到了另一条赛事。试试直接搜索名称。
      </p>
      <div className="mt-6 flex gap-2">
        <Link href="/" className="rounded-xl bg-ink px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-accent">回到发现页</Link>
        <Link href="/?scope=all" className="rounded-xl border border-line bg-surface px-4 py-2 text-[13.5px] font-semibold hover:border-ink">浏览全部赛事</Link>
      </div>
    </div>
  );
}

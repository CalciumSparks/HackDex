"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const SUGGESTIONS = [
  { q: "AI Agent", label: "AI Agent" },
  { q: "黑客松", label: "黑客松" },
  { q: "Web3", label: "Web3" },
  { q: "上海", label: "上海" },
  { q: "深圳", label: "深圳" },
  { q: "Gemini", label: "Gemini" },
  { q: "具身智能", label: "具身智能" },
  { q: "Fintech", label: "Fintech" },
];

export function SearchBar({
  initialQuery = "",
  size = "lg",
  autoFocus = false,
  basePath = "/",
  placeholder = "搜索赛事、主办方、城市或赛道…",
}: {
  initialQuery?: string;
  size?: "lg" | "sm";
  autoFocus?: boolean;
  basePath?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep in sync when navigating (back/forward, suggestion clicks).
  useEffect(() => {
    setValue(searchParams.get("q") ?? "");
  }, [searchParams]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  function submit(q: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (q.trim()) params.set("q", q.trim());
    else params.delete("q");
    params.delete("page");
    const qs = params.toString();
    router.push(qs ? `${basePath}?${qs}` : basePath);
  }

  return (
    <div className="w-full">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submit(value);
        }}
        className={`group relative flex w-full items-center rounded-2xl border bg-surface transition-shadow focus-within:border-ink focus-within:shadow-pop ${
          size === "lg" ? "h-[54px] border-line-strong pl-4 pr-1.5" : "h-[42px] border-line pl-3 pr-1"
        }`}
      >
        <svg
          width={size === "lg" ? 20 : 16}
          height={size === "lg" ? 20 : 16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden
          className="shrink-0 text-faint"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          name="q"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          aria-label="搜索赛事"
          className={`w-full bg-transparent outline-none placeholder:text-faint ${
            size === "lg" ? "px-3 text-[16px]" : "px-2.5 text-[14px]"
          }`}
        />
        {value ? (
          <button
            type="button"
            onClick={() => {
              setValue("");
              inputRef.current?.focus();
            }}
            aria-label="清空搜索"
            className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-faint hover:bg-ink-soft hover:text-ink"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        ) : null}
        <button
          type="submit"
          className={`shrink-0 rounded-xl bg-ink font-semibold text-white transition-colors hover:bg-accent ${
            size === "lg" ? "h-[42px] px-5 text-[14px]" : "h-[32px] px-3.5 text-[13px]"
          }`}
        >
          搜索
        </button>
      </form>

      {size === "lg" ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
          <span className="mr-1 text-faint">试试</span>
          {SUGGESTIONS.map((s) => (
            <button
              key={s.q}
              type="button"
              onClick={() => {
                setValue(s.q);
                submit(s.q);
              }}
              className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium transition-colors hover:border-ink hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

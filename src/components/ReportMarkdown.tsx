import React from "react";

/**
 * Minimal, safe markdown → React renderer for HackDex data reports.
 * Supports: `##` / `###` headings, `| tables |`, `- lists`, `> quotes`, paragraphs,
 * inline `**bold**` and `` `code` ``. Raw HTML is NEVER interpreted — every string
 * is emitted as a React text node, so there is no injection surface.
 */

type Block =
  | { kind: "heading"; level: 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; header: string[]; rows: string[][] };

function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|")) t = t.slice(0, -1);
  return t.split("|").map((c) => c.trim());
}

const SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;

export function parseMarkdown(md: string): Block[] {
  // Normalise line endings; strip any control characters that could confuse layout.
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Heading
    if (/^###\s+/.test(trimmed)) {
      blocks.push({ kind: "heading", level: 3, text: trimmed.slice(4).trim() });
      i++;
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      blocks.push({ kind: "heading", level: 2, text: trimmed.slice(3).trim() });
      i++;
      continue;
    }
    if (/^#\s+/.test(trimmed)) {
      blocks.push({ kind: "heading", level: 2, text: trimmed.slice(2).trim() });
      i++;
      continue;
    }
    // Table: header row followed by a separator row
    if (trimmed.includes("|") && i + 1 < lines.length && SEP_RE.test(lines[i + 1])) {
      const header = splitRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        const cells = splitRow(lines[i]);
        while (cells.length < header.length) cells.push("");
        rows.push(cells.slice(0, header.length));
        i++;
      }
      blocks.push({ kind: "table", header, rows });
      continue;
    }
    // Quote
    if (trimmed.startsWith(">")) {
      const parts: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        parts.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", text: parts.join(" ") });
      continue;
    }
    // Bullet list
    if (/^-\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^-\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^-\s+/, ""));
        i++;
      }
      blocks.push({ kind: "list", items });
      continue;
    }
    // Paragraph: collect until a blank line or a block starter
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,3}\s|>\s?|-\s+)/.test(lines[i].trim()) &&
      !(lines[i].trim().includes("|") && i + 1 < lines.length && SEP_RE.test(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length > 0) blocks.push({ kind: "paragraph", text: para.join(" ") });
    else i++;
  }
  return blocks;
}

/** Inline formatting: **bold** and `code`. Returns React nodes; text is always plain text. */
export function renderInline(text: string, keyPrefix = "i"): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      out.push(
        <strong key={`${keyPrefix}-b${n++}`} className="font-semibold text-ink">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      out.push(
        <code key={`${keyPrefix}-c${n++}`} className="rounded bg-ink-soft px-1 py-0.5 font-mono text-[0.9em] text-ink">
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function ReportMarkdown({ markdown, className = "" }: { markdown: string; className?: string }) {
  const blocks = parseMarkdown(markdown);
  return (
    <div className={`report-md ${className}`}>
      {blocks.map((b, idx) => {
        switch (b.kind) {
          case "heading":
            return b.level === 2 ? (
              <h2 key={idx} className="mt-8 border-b border-line pb-2 text-[19px] font-bold tracking-[-0.015em] text-ink first:mt-0 sm:text-[21px]">
                {renderInline(b.text, `h${idx}`)}
              </h2>
            ) : (
              <h3 key={idx} className="mt-5 text-[15.5px] font-bold tracking-[-0.01em] text-ink">
                {renderInline(b.text, `h${idx}`)}
              </h3>
            );
          case "paragraph":
            return (
              <p key={idx} className="mt-2 text-[14px] leading-relaxed text-muted">
                {renderInline(b.text, `p${idx}`)}
              </p>
            );
          case "quote":
            return (
              <p key={idx} className="mt-3 rounded-r-lg border-l-2 border-accent bg-accent-soft/50 px-3 py-2 text-[13px] leading-relaxed text-muted">
                {renderInline(b.text, `q${idx}`)}
              </p>
            );
          case "list":
            return (
              <ul key={idx} className="mt-2.5 space-y-1.5 text-[14px] leading-relaxed text-muted">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-2">
                    <span aria-hidden className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-accent" />
                    <span className="min-w-0">{renderInline(it, `l${idx}-${j}`)}</span>
                  </li>
                ))}
              </ul>
            );
          case "table":
            return (
              <div key={idx} className="mt-3 overflow-x-auto rounded-card border border-line bg-surface">
                <table className="w-full min-w-[420px] border-collapse text-left text-[13.5px]">
                  <thead>
                    <tr className="border-b border-line bg-paper/60">
                      {b.header.map((h, j) => (
                        <th key={j} scope="col" className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
                          {renderInline(h, `th${idx}-${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className="border-b border-line/70 last:border-0">
                        {row.map((cell, c) => (
                          <td key={c} className={`px-3 py-2 align-top leading-snug ${c === 0 ? "font-medium text-ink" : "text-muted"} ${c > 0 && /^[\d,.\-—¥% ]+$/.test(cell) ? "tabular whitespace-nowrap" : ""}`}>
                            {renderInline(cell, `td${idx}-${r}-${c}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}

export default ReportMarkdown;

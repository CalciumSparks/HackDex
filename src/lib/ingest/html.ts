/**
 * Tiny dependency-free HTML helpers for semi-structured sources: strip tags, decode
 * entities, pull attribute values / link cards out of listing pages. Not a full parser —
 * deliberate: we only need tolerant extraction from hand-picked public pages.
 */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", middot: "·", laquo: "«", raquo: "»",
  copy: "©", reg: "®", trade: "™", bull: "•", times: "×", deg: "°", yen: "¥", euro: "€", pound: "£",
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => ENTITIES[n] ?? m);
}

function safeCodePoint(n: number): string {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function attr(tagHtml: string, name: string): string | null {
  const m = tagHtml.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "") : null;
}

/** Find <a href> ... </a> anchors and return their href + inner text. */
export function extractAnchors(html: string): { href: string; text: string; html: string }[] {
  const out: { href: string; text: string; html: string }[] = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const href = attr(m[1], "href");
    if (!href) continue;
    out.push({ href, text: stripTags(m[2]), html: m[2] });
  }
  return out;
}

/** All JSON-LD blocks on a page, parsed. */
export function extractJsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const j = JSON.parse(m[1].trim()) as unknown;
      const nodes = Array.isArray(j) ? j : (j as { "@graph"?: unknown[] })["@graph"] ?? [j];
      for (const n of nodes) if (n && typeof n === "object") out.push(n as Record<string, unknown>);
    } catch {
      /* skip malformed block */
    }
  }
  return out;
}

/** Decode a Next.js RSC flight payload (`self.__next_f.push([1,"..."]`) to one string. */
export function decodeNextFlight(html: string): string {
  const pushes = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)].map((m) => {
    try {
      return JSON.parse(`"${m[1]}"`) as string;
    } catch {
      return "";
    }
  });
  return pushes.join("");
}

/** Scan a balanced-bracket JSON value (array or object) starting at `start`, tolerant of strings/escapes. */
export function scanBalanced(s: string, start: number): { value: unknown; end: number } | null {
  if (start < 0 || start >= s.length) return null;
  const open = s[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) {
        try {
          return { value: JSON.parse(s.slice(start, i + 1)), end: i + 1 };
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function absoluteUrl(href: string, base: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

export function stripTracking(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|ref_|refer|source$|fbclid|gclid|ccm_|refer_user_id|share)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

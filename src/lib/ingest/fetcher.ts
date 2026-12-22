import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb, nowIso } from "../db";

export const USER_AGENT =
  "Mozilla/5.0 (compatible; HackDexBot/0.1; +hackathon-aggregator; polite)";

export interface FetchResult {
  url: string;
  status: number;
  contentType: string | null;
  text: string;
  bytes: number;
  sha256: string;
  /** True when this exact URL returned different bytes than the previous fetch. */
  changed: boolean;
  snapshotPath: string | null;
  fetchedAt: string;
}

interface FetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  accept?: string;
  /** Skip recording to raw_fetches (used for link checks). */
  record?: boolean;
}

const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;

function snapshotDir(sourceId: string): string {
  return path.join(process.cwd(), "data", "raw", sourceId);
}

/**
 * Polite fetch: identifies itself, requests gzip (fetch does automatically),
 * retries transient failures once, and records a content-hash snapshot so the
 * pipeline can do incremental (change-only) processing.
 */
export async function fetchText(sourceId: string, url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? 30000;
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: opts.accept ?? "application/json, text/html, application/xml, text/xml, */*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    ...(opts.headers ?? {}),
  };

  let lastErr: unknown = null;
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(1200 * (attempt + 1));
        continue;
      }
      break;
    } catch (e) {
      lastErr = e;
      await sleep(800 * (attempt + 1));
    }
  }
  if (!res) {
    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    if (opts.record !== false) recordFetch(sourceId, url, null, null, "", null, `fetch failed: ${msg}`);
    throw new Error(`fetch ${url} failed: ${msg}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString("utf8");
  const sha = crypto.createHash("sha256").update(buf).digest("hex");
  const fetchedAt = nowIso();

  let snapshotPath: string | null = null;
  let changed = true;
  if (opts.record !== false) {
    const rec = recordFetch(sourceId, url, res.status, res.headers.get("content-type"), text, sha, res.ok ? null : `HTTP ${res.status}`);
    snapshotPath = rec.snapshotPath;
    changed = rec.changed;
  }
  if (!res.ok) {
    throw new Error(`fetch ${url} returned HTTP ${res.status}`);
  }
  return {
    url,
    status: res.status,
    contentType: res.headers.get("content-type"),
    text,
    bytes: buf.length,
    sha256: sha,
    changed,
    snapshotPath,
    fetchedAt,
  };
}

function recordFetch(
  sourceId: string,
  url: string,
  status: number | null,
  contentType: string | null,
  text: string,
  sha: string | null,
  error: string | null,
): { changed: boolean; snapshotPath: string | null } {
  const db = getDb();
  const prev = db
    .prepare("SELECT sha256, snapshot_path FROM raw_fetches WHERE source_id = ? AND url = ? ORDER BY id DESC LIMIT 1")
    .get(sourceId, url) as { sha256: string; snapshot_path: string | null } | undefined;
  const hash = sha ?? "";
  const changed = !prev || prev.sha256 !== hash;
  let snapshotPath: string | null = prev?.snapshot_path ?? null;
  if (changed && sha && text) {
    const dir = snapshotDir(sourceId);
    fs.mkdirSync(dir, { recursive: true });
    const ext = /json/.test(contentType ?? "") ? "json" : /html/.test(contentType ?? "") ? "html" : "txt";
    const file = path.join(dir, `${sha.slice(0, 16)}.${ext}`);
    let toWrite = text;
    if (Buffer.byteLength(text) > MAX_SNAPSHOT_BYTES) toWrite = text.slice(0, MAX_SNAPSHOT_BYTES);
    fs.writeFileSync(file, toWrite, "utf8");
    snapshotPath = path.relative(process.cwd(), file).replace(/\\/g, "/");
  }
  db.prepare(
    "INSERT INTO raw_fetches (source_id, url, http_status, content_type, bytes, sha256, snapshot_path, fetched_at, changed, error) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run(sourceId, url, status, contentType, Buffer.byteLength(text), hash, snapshotPath, nowIso(), changed ? 1 : 0, error);
  // Keep only the last 20 fetch log rows per URL to bound growth.
  db.prepare(
    `DELETE FROM raw_fetches WHERE source_id = ? AND url = ? AND id NOT IN (
       SELECT id FROM raw_fetches WHERE source_id = ? AND url = ? ORDER BY id DESC LIMIT 20
     )`,
  ).run(sourceId, url, sourceId, url);
  return { changed, snapshotPath };
}

/** Minimal robots.txt check for `User-agent: *` / our bot name (Disallow rules). */
export async function checkRobotsAllowed(baseUrl: string, pathname: string): Promise<boolean> {
  try {
    const origin = new URL(baseUrl).origin;
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return true;
    const txt = await res.text();
    const lines = txt.split(/\r?\n/);
    let applies = false;
    const disallows: string[] = [];
    for (const raw of lines) {
      const line = raw.replace(/#.*$/, "").trim();
      const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === "user-agent") {
        applies = val === "*" || /hackdex/i.test(val);
      } else if (key === "disallow" && applies && val) {
        disallows.push(val);
      }
    }
    if (disallows.length === 0) return true;
    return !disallows.some((rule) => {
      const re = new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*"));
      return re.test(pathname);
    });
  } catch {
    return true;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Sequential polite delay between paginated requests. */
export function politeDelay(ms = 350): Promise<void> {
  return sleep(ms);
}

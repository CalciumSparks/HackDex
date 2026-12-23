import type { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import { nowIso } from "./db";

/**
 * HackDex API keys.
 *
 * Raw keys look like `hd_live_<64 hex chars>` and are shown to the caller exactly once,
 * at creation time. Only the SHA-256 hash is persisted (table `api_keys`), so a database
 * leak does not expose usable credentials. Tiers:
 *   - free    : self-serve key created via POST /api/v1/keys
 *   - partner : manually promoted in the database (higher rate limits)
 */

export const API_KEY_PREFIX = "hd_live_";
export const API_KEY_TIERS = ["free", "partner"] as const;
export type ApiKeyTier = (typeof API_KEY_TIERS)[number];

export interface ApiKeyRow {
  id: number;
  key_hash: string;
  key_prefix: string;
  label: string | null;
  email: string | null;
  tier: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Public view of a key: never includes the hash. */
export interface ApiKeyMeta {
  id: number;
  prefix: string;
  label: string | null;
  email: string | null;
  tier: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface CreatedApiKey {
  /** The only time the raw key is available in plaintext. */
  key: string;
  record: ApiKeyMeta;
}

const MAX_LABEL = 80;
const MAX_EMAIL = 160;

export function normalizeTier(tier: string | null | undefined): ApiKeyTier {
  return tier === "partner" ? "partner" : "free";
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

/** Generate a new raw key: `hd_live_` + 32 random bytes as hex (64 chars). */
export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${crypto.randomBytes(32).toString("hex")}`;
}

/** Display prefix (e.g. `hd_live_1a2b3c4d`) safe to show in listings. */
export function keyPrefix(rawKey: string): string {
  return rawKey.slice(0, API_KEY_PREFIX.length + 8);
}

function cleanLabel(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, MAX_LABEL) : null;
}

function cleanEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (!s || s.length > MAX_EMAIL) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}

export function toKeyMeta(row: ApiKeyRow): ApiKeyMeta {
  return {
    id: row.id,
    prefix: row.key_prefix,
    label: row.label,
    email: row.email,
    tier: normalizeTier(row.tier),
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    revoked_at: row.revoked_at,
  };
}

export function createApiKey(db: DatabaseSync, input: { label?: unknown; email?: unknown } = {}): CreatedApiKey {
  const key = generateApiKey();
  const hash = hashApiKey(key);
  const prefix = keyPrefix(key);
  const label = cleanLabel(input.label);
  const email = cleanEmail(input.email);
  const createdAt = nowIso();
  const info = db
    .prepare("INSERT INTO api_keys (key_hash, key_prefix, label, email, tier, created_at) VALUES (?, ?, ?, ?, 'free', ?)")
    .run(hash, prefix, label, email, createdAt);
  const id = Number(info.lastInsertRowid);
  const row = db.prepare("SELECT * FROM api_keys WHERE id = ?").get(id) as unknown as ApiKeyRow;
  return { key, record: toKeyMeta(row) };
}

/**
 * Resolve a raw key to its (non-revoked) record and touch `last_used_at`.
 * Returns null when the key is unknown, malformed or revoked.
 */
export function verifyApiKey(db: DatabaseSync, rawKey: string | null | undefined): ApiKeyMeta | null {
  if (!rawKey || typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith(API_KEY_PREFIX) || trimmed.length > 128) return null;
  const hash = hashApiKey(trimmed);
  const row = db.prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(hash) as unknown as ApiKeyRow | undefined;
  if (!row || row.revoked_at) return null;
  const now = nowIso();
  try {
    db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(now, row.id);
  } catch {
    /* best-effort touch; verification still succeeds */
  }
  return toKeyMeta({ ...row, last_used_at: now });
}

/** Look up a key record by hash without touching last_used_at (used by key management routes). */
export function findApiKeyByRaw(db: DatabaseSync, rawKey: string | null | undefined): ApiKeyRow | null {
  if (!rawKey || typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith(API_KEY_PREFIX) || trimmed.length > 128) return null;
  const row = db.prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(hashApiKey(trimmed)) as unknown as ApiKeyRow | undefined;
  return row ?? null;
}

/** Metadata for every key, newest first. Never exposes hashes. */
export function listApiKeys(db: DatabaseSync, opts: { includeRevoked?: boolean } = {}): ApiKeyMeta[] {
  const rows = (
    opts.includeRevoked
      ? db.prepare("SELECT * FROM api_keys ORDER BY id DESC LIMIT 500").all()
      : db.prepare("SELECT * FROM api_keys WHERE revoked_at IS NULL ORDER BY id DESC LIMIT 500").all()
  ) as unknown as ApiKeyRow[];
  return rows.map(toKeyMeta);
}

/** Soft-revoke a key. Returns true when an active key was revoked. */
export function revokeApiKey(db: DatabaseSync, id: number): boolean {
  if (!Number.isInteger(id) || id <= 0) return false;
  const now = nowIso();
  const info = db.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now, id);
  return Number(info.changes) > 0;
}

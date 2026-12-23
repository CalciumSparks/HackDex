import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  homepage TEXT NOT NULL,
  fetch_interval_minutes INTEGER NOT NULL DEFAULT 360,
  trust_weight REAL NOT NULL DEFAULT 0.7,
  robots_policy TEXT NOT NULL DEFAULT '',
  adapter_config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  last_status TEXT,
  last_error TEXT,
  last_record_count INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_alt TEXT,
  summary TEXT,
  description TEXT,
  organizer TEXT,
  organizer_url TEXT,
  mode TEXT NOT NULL DEFAULT 'unknown',
  city TEXT,
  city_en TEXT,
  region TEXT,
  country TEXT,
  country_code TEXT,
  continent TEXT,
  venue TEXT,
  lat REAL,
  lng REAL,
  geo_confidence REAL,
  start_at TEXT,
  end_at TEXT,
  start_date TEXT,
  end_date TEXT,
  reg_deadline TEXT,
  reg_deadline_precision TEXT,
  deadline_kind TEXT,
  reg_start_at TEXT,
  official_url TEXT,
  apply_url TEXT,
  cover_image TEXT,
  prize_raw TEXT,
  prize_amount REAL,
  prize_currency TEXT,
  prize_cny REAL,
  team_min INTEGER,
  team_max INTEGER,
  team_raw TEXT,
  eligibility_raw TEXT,
  fee_raw TEXT,
  fee_amount REAL,
  fee_currency TEXT,
  fee_cny REAL,
  fee_evidence TEXT,
  fee_per_team INTEGER NOT NULL DEFAULT 0,
  cost TEXT NOT NULL DEFAULT 'unknown',
  participants_count INTEGER,
  locale TEXT NOT NULL DEFAULT 'en',
  source_count INTEGER NOT NULL DEFAULT 0,
  quality_score REAL,
  trust_score REAL,
  field_confidence TEXT NOT NULL DEFAULT '{}',
  field_sources TEXT NOT NULL DEFAULT '{}',
  last_verified_at TEXT,
  verified_by TEXT,
  link_status TEXT NOT NULL DEFAULT 'unknown',
  link_checked_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  manual_override INTEGER NOT NULL DEFAULT 0,
  merged_into INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_start_date ON events(start_date);
CREATE INDEX IF NOT EXISTS idx_events_reg_deadline ON events(reg_deadline);
CREATE INDEX IF NOT EXISTS idx_events_mode ON events(mode);
CREATE INDEX IF NOT EXISTS idx_events_city ON events(city);
CREATE INDEX IF NOT EXISTS idx_events_country ON events(country_code);

CREATE TABLE IF NOT EXISTS event_categories (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  PRIMARY KEY (event_id, category)
);
CREATE INDEX IF NOT EXISTS idx_event_categories_cat ON event_categories(category);

CREATE TABLE IF NOT EXISTS event_tags (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (event_id, tag)
);

CREATE TABLE IF NOT EXISTS event_eligibility (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  PRIMARY KEY (event_id, key)
);

CREATE TABLE IF NOT EXISTS event_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id),
  external_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  apply_url TEXT,
  title TEXT NOT NULL,
  raw_hash TEXT NOT NULL,
  extracted_json TEXT NOT NULL,
  confidence REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_changed_at TEXT NOT NULL,
  verified_at TEXT,
  UNIQUE (source_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_event_sources_event ON event_sources(event_id);

CREATE TABLE IF NOT EXISTS raw_fetches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  url TEXT NOT NULL,
  http_status INTEGER,
  content_type TEXT,
  bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  snapshot_path TEXT,
  fetched_at TEXT NOT NULL,
  changed INTEGER NOT NULL DEFAULT 1,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_raw_fetches_source_url ON raw_fetches(source_id, url);

CREATE TABLE IF NOT EXISTS merge_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_a INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  event_b INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  score REAL NOT NULL,
  title_score REAL,
  reasons TEXT NOT NULL DEFAULT '[]',
  decision TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (event_a, event_b)
);

CREATE TABLE IF NOT EXISTS merge_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_event_id INTEGER NOT NULL,
  into_event_id INTEGER NOT NULL,
  score REAL,
  method TEXT NOT NULL,
  note TEXT,
  snapshot TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  organizer TEXT,
  official_url TEXT,
  apply_url TEXT,
  mode TEXT,
  city TEXT,
  start_date TEXT,
  end_date TEXT,
  reg_deadline TEXT,
  prize_raw TEXT,
  description TEXT,
  contact TEXT,
  submitter TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  event_id INTEGER,
  fee_raw TEXT,
  email TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT,
  stats TEXT
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  params TEXT NOT NULL,
  email TEXT,
  created_at TEXT NOT NULL,
  last_access_at TEXT
);

CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  label TEXT,
  email TEXT,
  tier TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS api_usage_daily (
  day TEXT NOT NULL,
  subject TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, subject)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS notification_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  UNIQUE (subscription_id, event_id, kind)
);

CREATE TABLE IF NOT EXISTS digest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  stats TEXT NOT NULL,
  report_md TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (kind, period_key)
);

CREATE TABLE IF NOT EXISTS organizer_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  claim_id INTEGER,
  token_hash TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  organizer_name TEXT NOT NULL,
  contact_email TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_organizer_tokens_event ON organizer_tokens(event_id);

CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  organizer_name TEXT NOT NULL,
  contact_email TEXT,
  role TEXT,
  evidence_url TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_note TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_claims_event ON claims(event_id);

CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  suggested_value TEXT NOT NULL,
  note TEXT,
  contact TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_corrections_event ON corrections(event_id);

CREATE TABLE IF NOT EXISTS team_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  contact TEXT,
  role TEXT,
  skills TEXT,
  looking_for TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_team_posts_event ON team_posts(event_id);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  team_name TEXT,
  members TEXT,
  summary TEXT,
  repo_url TEXT,
  demo_url TEXT,
  cover_image TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  contact TEXT,
  owner_token TEXT,
  status TEXT NOT NULL DEFAULT 'published',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_event ON projects(event_id);

CREATE TABLE IF NOT EXISTS event_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_event_changes_event ON event_changes(event_id);
CREATE INDEX IF NOT EXISTS idx_event_changes_created ON event_changes(created_at);

CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
  title,
  summary,
  organizer,
  city,
  categories,
  tags,
  description,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

function migrateColumns(db: DatabaseSync): void {
  const ensure = (table: string, col: string, ddl: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (cols.length > 0 && !cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  ensure("events", "fee_amount", "fee_amount REAL");
  ensure("events", "fee_currency", "fee_currency TEXT");
  ensure("events", "fee_cny", "fee_cny REAL");
  ensure("events", "fee_evidence", "fee_evidence TEXT");
  ensure("events", "fee_per_team", "fee_per_team INTEGER NOT NULL DEFAULT 0");
  ensure("submissions", "fee_raw", "fee_raw TEXT");
  ensure("projects", "owner_token", "owner_token TEXT");
  ensure("submissions", "email", "email TEXT");
}

export function dbPath(): string {
  return process.env.HACKDEX_DB ?? path.join(process.cwd(), "data", "hackdex.db");
}

declare global {
  // eslint-disable-next-line no-var
  var __hackdexDb: { path: string; db: DatabaseSync } | undefined;
}

function open(): DatabaseSync {
  const p = dbPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const db = new DatabaseSync(p);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  // Lightweight column migrations for databases created by earlier builds.
  migrateColumns(db);
  // Migration: earlier builds created events_fts with the trigram tokenizer; the index now
  // relies on unicode61 + CJK bigram segmentation (see segment() in pipeline.ts). Recreate if needed.
  const ftsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'events_fts'").get() as { sql?: string } | undefined)?.sql ?? "";
  if (/trigram/i.test(ftsSql)) {
    db.exec("DROP TABLE events_fts;");
    db.exec(SCHEMA);
  }
  return db;
}

/** Process-wide singleton connection (safe for Next.js hot reload). */
export function getDb(): DatabaseSync {
  const p = dbPath();
  if (!globalThis.__hackdexDb || globalThis.__hackdexDb.path !== p) {
    globalThis.__hackdexDb = { path: p, db: open() };
  }
  return globalThis.__hackdexDb.db;
}

/** For CLI scripts: a fresh connection that can be closed explicitly. */
export function openDb(): DatabaseSync {
  return open();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function jsonParse<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  }
}

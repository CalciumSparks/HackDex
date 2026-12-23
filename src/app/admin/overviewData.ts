import type { DatabaseSync } from "node:sqlite";
import { jsonParse } from "@/lib/db";
import { listAudit } from "@/lib/audit";
import { getIndexStats } from "@/lib/search";

const DAY_MS = 86_400_000;

function ymd(iso: string): string {
  return iso.slice(0, 10);
}

export interface OverviewPayload {
  counts: Record<string, number>;
  series: { day: string; changes: number; submissions: number }[];
  lastIngest: {
    id: number;
    started_at: string;
    finished_at: string | null;
    status: string | null;
    durationMs: number | null;
    sources: { sourceId: string; fetched: number; created: number; attached: number; updated: number; errors: number }[];
  } | null;
  coverage: { key: string; count: number; pct: number }[];
  sourceErrors: { id: string; name: string; last_status: string | null; last_error: string | null; last_run_at: string | null }[];
  recentAudit: ReturnType<typeof listAudit>;
  index: { total: number; live: number; zh: number; sources: number; cities: number; countries: number; lastIngestAt: string | null };
}

/** Build all dashboard metrics for /admin (and /api/admin/overview) from one place. */
export function buildOverviewData(db: DatabaseSync): OverviewPayload {
  const one = (sql: string): number => (db.prepare(sql).get() as { n: number }).n;

  const idx = getIndexStats(db);
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  // 14-day series (UTC days, oldest → newest)
  const days: string[] = [];
  for (let i = 13; i >= 0; i--) days.push(ymd(new Date(todayUtc.getTime() - i * DAY_MS).toISOString()));
  const since = `${days[0]}T00:00:00.000Z`;

  const changeRows = db.prepare("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM event_changes WHERE created_at >= ? GROUP BY day").all(since) as { day: string; n: number }[];
  const subRows = db.prepare("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM submissions WHERE created_at >= ? GROUP BY day").all(since) as { day: string; n: number }[];
  const changeMap = new Map(changeRows.map((r) => [r.day, r.n]));
  const subMap = new Map(subRows.map((r) => [r.day, r.n]));
  const series = days.map((d) => ({ day: d, changes: changeMap.get(d) ?? 0, submissions: subMap.get(d) ?? 0 }));

  const counts = {
    activeEvents: one("SELECT COUNT(*) AS n FROM events WHERE is_active = 1 AND merged_into IS NULL"),
    liveEvents: idx.live,
    featured: one("SELECT COUNT(*) AS n FROM events WHERE is_active = 1 AND merged_into IS NULL AND featured = 1"),
    inactiveEvents: one("SELECT COUNT(*) AS n FROM events WHERE is_active = 0 AND merged_into IS NULL"),
    mergedEvents: one("SELECT COUNT(*) AS n FROM events WHERE merged_into IS NOT NULL"),
    pendingSubmissions: one("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'"),
    pendingReports: one("SELECT COUNT(*) AS n FROM post_reports WHERE status = 'pending'"),
    pendingClaims: one("SELECT COUNT(*) AS n FROM claims WHERE status = 'pending'"),
    pendingCorrections: one("SELECT COUNT(*) AS n FROM corrections WHERE status = 'pending'"),
    pendingMerges: one("SELECT COUNT(*) AS n FROM merge_candidates WHERE decision = 'pending'"),
    openTeamPosts: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'open'"),
    hiddenTeamPosts: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'hidden'"),
    closedTeamPosts: one("SELECT COUNT(*) AS n FROM team_posts WHERE status = 'closed'"),
    projects: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'published'"),
    hiddenProjects: one("SELECT COUNT(*) AS n FROM projects WHERE status = 'hidden'"),
    hiddenComments: one("SELECT COUNT(*) AS n FROM post_comments WHERE status = 'hidden'"),
    users: one("SELECT COUNT(*) AS n FROM users"),
    admins: one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
    bannedUsers: one("SELECT COUNT(*) AS n FROM users WHERE banned_until IS NOT NULL AND julianday(banned_until) > julianday('now')"),
    sourcesWithErrors: one("SELECT COUNT(*) AS n FROM sources WHERE last_status = 'error'"),
    sourcesEnabled: one("SELECT COUNT(*) AS n FROM sources WHERE enabled = 1"),
    closing7: idx.closing7,
  };

  const lastRunRow = db
    .prepare("SELECT id, kind, started_at, finished_at, status, stats FROM runs WHERE kind = 'ingest' ORDER BY id DESC LIMIT 1")
    .get() as { id: number; kind: string; started_at: string; finished_at: string | null; status: string | null; stats: string | null } | undefined;
  const lastIngest = lastRunRow
    ? {
        id: lastRunRow.id,
        started_at: lastRunRow.started_at,
        finished_at: lastRunRow.finished_at,
        status: lastRunRow.status,
        durationMs: lastRunRow.finished_at ? Math.max(0, Date.parse(lastRunRow.finished_at) - Date.parse(lastRunRow.started_at)) : null,
        sources: jsonParse<{ sourceId: string; fetched: number; created: number; attached: number; updated: number; errors?: string[] }[]>(lastRunRow.stats, []).map((s) => ({
          sourceId: s.sourceId,
          fetched: s.fetched,
          created: s.created,
          attached: s.attached,
          updated: s.updated,
          errors: s.errors?.length ?? 0,
        })),
      }
    : null;

  // Field coverage over active events (same SQL as src/cli/stats.ts).
  const cov = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(start_date IS NOT NULL) AS start_date, SUM(reg_deadline IS NOT NULL) AS reg_deadline, SUM(organizer IS NOT NULL) AS organizer,
              SUM(mode != 'unknown') AS mode, SUM(city IS NOT NULL OR mode = 'online') AS place, SUM(country_code IS NOT NULL) AS country,
              SUM(prize_cny IS NOT NULL AND prize_cny > 0) AS prize_cny, SUM(description IS NOT NULL) AS description, SUM(cover_image IS NOT NULL) AS cover,
              SUM(eligibility_raw IS NOT NULL) AS eligibility, SUM(team_min IS NOT NULL) AS team, SUM(lat IS NOT NULL) AS coords,
              SUM(fee_raw IS NOT NULL OR fee_amount IS NOT NULL OR cost != 'unknown') AS fee
       FROM events WHERE is_active = 1 AND merged_into IS NULL`,
    )
    .get() as Record<string, number | null>;
  const total = Number(cov.total ?? 0);
  const coverage = Object.entries(cov)
    .filter(([k]) => k !== "total")
    .map(([k, v]) => ({ key: k, count: Number(v ?? 0), pct: total > 0 ? Math.round((Number(v ?? 0) / total) * 100) : 0 }));

  const sourceErrors = (db
    .prepare("SELECT id, name, last_status, last_error, last_run_at FROM sources WHERE last_status = 'error' OR last_error IS NOT NULL ORDER BY last_run_at DESC LIMIT 10")
    .all() as { id: string; name: string; last_status: string | null; last_error: string | null; last_run_at: string | null }[]).map((r) => ({ id: r.id, name: r.name, last_status: r.last_status ?? null, last_error: r.last_error ?? null, last_run_at: r.last_run_at ?? null }));

  return {
    counts,
    series,
    lastIngest,
    coverage,
    sourceErrors,
    recentAudit: listAudit(db, 10),
    index: { total: idx.total, live: idx.live, zh: idx.zh, sources: idx.sources, cities: idx.cities, countries: idx.countries, lastIngestAt: idx.lastIngestAt },
  };
}

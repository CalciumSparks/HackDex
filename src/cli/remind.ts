/**
 * Deadline reminder report for saved searches (subscriptions).
 *
 *   npx tsx src/cli/remind.ts                 # default window: 7 days
 *   npx tsx src/cli/remind.ts --days 3
 *   npx tsx src/cli/remind.ts --json          # machine-readable JSON
 *   npx tsx src/cli/remind.ts --token <tok>   # only one subscription
 *
 * For each stored subscription it resolves the saved filter to a SearchQuery, runs
 * `searchAll`, then keeps events whose deadline (reg_deadline ?? start_date, end of day UTC)
 * falls within the next N days and are still actionable. Subscriptions that are not
 * registered emails are simply skipped by `src/cli/notify.ts`; this CLI covers every token.
 */
import { openDb } from "../lib/db";
import { searchAll } from "../lib/search";
import type { EventView } from "../lib/types";
import {
  listSubscriptions,
  resolveSubscription,
  describeQuery,
  siteBaseUrl,
  subscriptionUrls,
  isValidToken,
  getSubscriptionRow,
} from "../lib/subscriptions";
import { formatBeijing, formatDateRangeZh } from "../lib/format";

const DAY_MS = 86_400_000;

function arg(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  if (i < 0) return null;
  const next = process.argv[i + 1];
  return next && !next.startsWith("--") ? next : null;
}

const JSON_OUT = process.argv.includes("--json");
const WATCH = process.argv.includes("--watch");
const MARK_SENT = process.argv.includes("--mark-sent");
const INTERVAL_SEC = Math.max(15, Math.floor(Number(arg("--every") ?? 300)) || 300);
const DAYS = Math.max(1, Math.min(60, Math.floor(Number(arg("--days") ?? 7)) || 7));
const ONLY_TOKEN = arg("--token");
const BASE = siteBaseUrl();
const NOW = new Date();

interface ClosingItem {
  id: number;
  slug: string;
  title: string;
  organizer: string | null;
  status: string;
  days_left: number | null;
  deadline_at: string;
  deadline_kind: "reg_deadline" | "start_date";
  reg_deadline: string | null;
  start_date: string | null;
  end_date: string | null;
  start_at: string | null;
  url: string;
  /** true when a prior run already recorded this (subscription, event, days-left bucket) reminder. */
  already_notified: boolean;
}

interface SubReport {
  token: string;
  params: string;
  label: string;
  urls: ReturnType<typeof subscriptionUrls>;
  /** Events matching the saved filter (live scope as stored). */
  matched: number;
  /** Events whose deadline falls within the window. */
  closing: ClosingItem[];
}

/** Deadline timestamp used for the window: explicit reg_deadline, else end of start_date (UTC). */
function deadlineOf(e: EventView): { iso: string; kind: "reg_deadline" | "start_date" } | null {
  if (e.reg_deadline) {
    const t = Date.parse(e.reg_deadline);
    if (!Number.isNaN(t)) return { iso: e.reg_deadline, kind: "reg_deadline" };
  }
  if (e.start_date && /^\d{4}-\d{2}-\d{2}$/.test(e.start_date.slice(0, 10))) {
    const iso = `${e.start_date.slice(0, 10)}T23:59:59Z`;
    const t = Date.parse(iso);
    if (!Number.isNaN(t)) return { iso, kind: "start_date" };
  }
  return null;
}

/** Days-left buckets so a subscription is reminded at most once per (event, bucket). */
function reminderBucket(days: number): string {
  if (days <= 1) return "d1";
  if (days <= 3) return "d3";
  if (days <= 7) return "d7";
  return "later";
}

function daysUntil(iso: string): number {
  return Math.ceil((Date.parse(iso) - NOW.getTime()) / DAY_MS);
}

function buildReport(): SubReport[] {
  const db = openDb();
  try {
    const subs = listSubscriptions(db, BASE).filter((s) => !ONLY_TOKEN || s.token === ONLY_TOKEN);
    const reports: SubReport[] = [];
    const sentStmt = db.prepare("SELECT 1 AS x FROM notification_log WHERE subscription_id = ? AND event_id = ? AND kind = ?");
    const insertStmt = db.prepare("INSERT OR IGNORE INTO notification_log (subscription_id, event_id, kind, sent_at) VALUES (?,?,?,?)");
    for (const sub of subs) {
      const query = resolveSubscription(db, sub.token);
      if (!query) continue;
      const subRow = getSubscriptionRow(db, sub.token);
      if (!subRow) continue;
      const subId = subRow.id;
      // Feeds export the whole result set, not a page.
      const all = searchAll(db, { ...query, page: 1, pageSize: 60, sort: query.sort === "relevance" ? "deadline" : query.sort }, NOW);
      const closing: ClosingItem[] = [];
      for (const e of all) {
        if (e.status === "ended" || e.status === "closed" || e.status === "ongoing") continue;
        const dl = deadlineOf(e);
        if (!dl) continue;
        const d = daysUntil(dl.iso);
        if (d < 0 || d > DAYS) continue;
        const bucket = reminderBucket(d);
        const kind = `closing:${bucket}`;
        const already = !!sentStmt.get(subId, e.id, kind);
        if (MARK_SENT && !already && !JSON_OUT) insertStmt.run(subId, e.id, kind, NOW.toISOString());
        closing.push({
          id: e.id,
          slug: e.slug,
          title: e.title,
          organizer: e.organizer,
          status: e.status,
          days_left: d,
          deadline_at: dl.iso,
          deadline_kind: dl.kind,
          reg_deadline: e.reg_deadline,
          start_date: e.start_date,
          end_date: e.end_date,
          start_at: e.start_at,
          url: `${BASE}/events/${encodeURIComponent(e.slug)}`,
          already_notified: already,
        });
      }
      closing.sort((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0) || Date.parse(a.deadline_at) - Date.parse(b.deadline_at) || a.id - b.id);
      reports.push({
        token: sub.token,
        params: sub.params,
        label: describeQuery(query),
        urls: subscriptionUrls(sub.token, BASE),
        matched: all.length,
        closing,
      });
    }
    return reports;
  } finally {
    db.close();
  }
}

function deadlineLine(it: ClosingItem): string {
  const when = it.deadline_kind === "reg_deadline" ? `报名截止 ${formatBeijing(it.deadline_at, true)}` : `开始日期 ${formatDateRangeZh(it.start_date, it.end_date)}`;
  const left = it.days_left === 0 ? "今天截止" : `${it.days_left} 天后`;
  return `${when}（${left}）`;
}

function main() {
  if (!WATCH) {
    runOnce();
    return;
  }
  console.log(`remind --watch: every ${INTERVAL_SEC}s, window ${DAYS} day(s), mark-sent=${MARK_SENT}. Ctrl+C to stop.`);
  const tick = () => {
    try {
      runOnce(true);
    } catch (e) {
      console.error("[remind] tick failed:", e instanceof Error ? e.message : e);
    }
  };
  tick();
  setInterval(tick, INTERVAL_SEC * 1000);
}

function runOnce(quiet = false) {
  if (quiet) {
    // In watch mode only report the newly-reminded items (or an error), so the log stays small.
    const reports = buildReport();
    const fresh = reports.filter((r) => r.closing.some((c) => !c.already_notified));
    if (fresh.length > 0) {
      console.log(`[${new Date().toISOString()}] ${fresh.reduce((n, r) => n + r.closing.filter((c) => !c.already_notified).length, 0)} new reminder(s) across ${fresh.length} subscription(s)`);
      for (const r of fresh) for (const it of r.closing.filter((c) => !c.already_notified)) console.log(`   · [${it.days_left}d] ${r.label} — ${it.title}`);
    }
    return;
  }
  const reports = buildReport();
  const totalClosing = reports.reduce((n, r) => n + r.closing.length, 0);

  if (JSON_OUT) {
    const payload = {
      generatedAt: NOW.toISOString(),
      windowDays: DAYS,
      baseUrl: BASE,
      subscriptionCount: reports.length,
      closingCount: totalClosing,
      subscriptions: reports,
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`\nHackDex reminder report — ${NOW.toISOString()} · window ${DAYS} day(s) · ${reports.length} subscription(s)\n`);
  if (ONLY_TOKEN && !isValidToken(ONLY_TOKEN)) {
    console.log(`Invalid token format: ${ONLY_TOKEN}`);
    return;
  }
  if (reports.length === 0) {
    console.log("No subscriptions found. Create one with POST /api/subscribe {\"params\":\"category=ai&closing=7\"} or via the 订阅更新 button on the search page.\n");
    return;
  }

  for (const r of reports) {
    console.log(`── ${r.label}`);
    console.log(`   token : ${r.token}`);
    console.log(`   params: ${r.params || "(all live)"}`);
    console.log(`   feeds : rss=${r.urls.rss}`);
    console.log(`           ics=${r.urls.ics}`);
    console.log(`   matched ${r.matched} event(s); closing within ${DAYS} day(s): ${r.closing.length}`);
    if (r.closing.length === 0) {
      console.log("   (nothing closing in this window)");
    } else {
      for (const it of r.closing) {
        console.log(`   · [${it.days_left}d]${it.already_notified ? " (已提醒过)" : MARK_SENT ? " (新提醒)" : ""} ${it.title}`);
        console.log(`       ${deadlineLine(it)}${it.organizer ? ` · ${it.organizer}` : ""}`);
        console.log(`       ${it.url}`);
      }
    }
    console.log("");
  }
  console.log(`Total closing within ${DAYS} day(s): ${totalClosing} across ${reports.length} subscription(s).\n`);
}

main();

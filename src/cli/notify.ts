/**
 * Deadline reminder digest.
 *
 *   npx tsx src/cli/notify.ts [--days 3] [--dry-run] [--db path]
 *
 * Sends one digest email (via sendEmail) per distinct address stored in `subscriptions.email`,
 * listing live events whose registration deadline falls within the next N days (default 3).
 * Delivery is delegated to HACKDEX_WEBHOOK_URL; with no transport configured the helper logs
 * "[notify] (skipped, no transport) …" and reports skipped, so the CLI still completes cleanly.
 */
import { openDb } from "../lib/db";
import { searchAll, DEFAULT_QUERY } from "../lib/search";
import { sendEmail, siteUrl, isValidEmail } from "../lib/notify";
import { formatBeijing, formatDateRangeZh } from "../lib/format";

function arg(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

const DAYS = Math.max(1, Math.min(60, Number(arg("--days") ?? 3) || 3));
const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  const db = openDb();
  const now = new Date();
  const base = siteUrl();

  type SubRow = { email: string | null; params: string | null };
  const subs = db.prepare("SELECT email, params FROM subscriptions WHERE email IS NOT NULL AND trim(email) != ''").all() as unknown as SubRow[];
  const emails = [...new Set(subs.map((s) => (s.email ?? "").trim()).filter((e) => isValidEmail(e)))].sort();

  const closing = searchAll(db, { ...DEFAULT_QUERY, scope: "live", closingIn: DAYS, sort: "deadline", pageSize: 60 }, now)
    .filter((e) => e.status === "open" || e.status === "closing_soon" || e.status === "upcoming")
    .slice(0, 20);

  console.log(`HackDex notify — ${now.toISOString()} · window ${DAYS}d · ${closing.length} event(s) closing · ${emails.length} recipient(s)`);
  if (emails.length === 0) {
    console.log("[notify] no subscription emails found — nothing to send.");
    db.close();
    return;
  }
  if (closing.length === 0) {
    console.log(`[notify] no events closing within ${DAYS} days — nothing to send.`);
    db.close();
    return;
  }

  const subject = `HackDex · ${closing.length} 场黑客松将在 ${DAYS} 天内截止报名`;
  const lines = closing.map((e, i) => {
    const dl = e.reg_deadline ? formatBeijing(e.reg_deadline, true) : e.start_date ? formatDateRangeZh(e.start_date, e.end_date) : "时间待定";
    const left = e.days_left !== null ? `（还剩 ${e.days_left} 天）` : "";
    return `${i + 1}. ${e.title}\n   截止：${dl}${left}\n   链接：${base}/events/${e.slug}`;
  });
  const text = [
    `你订阅的 HackDex 截止提醒：以下赛事将在 ${DAYS} 天内截止报名。`,
    "",
    ...lines,
    "",
    "— HackDex · 黑客松活动聚合搜索",
    `${base}/  · 变更 RSS: ${base}/api/feeds/changes`,
  ].join("\n");

  const summary = { sent: 0, skipped: 0, failed: 0 };
  for (const to of emails) {
    if (DRY_RUN) {
      console.log(`[notify] (dry-run) to=${to} subject=${subject}`);
      summary.skipped++;
      continue;
    }
    const r = await sendEmail({ to, subject, text });
    if (r.sent) summary.sent++;
    else if (r.skipped) summary.skipped++;
    else summary.failed++;
  }
  console.log(`notify done — sent ${summary.sent}, skipped ${summary.skipped}, failed ${summary.failed}`);
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

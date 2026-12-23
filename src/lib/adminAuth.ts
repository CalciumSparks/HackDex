/**
 * Admin access control for the HackDex management console.
 *
 * Product rule: admin APIs/pages require an account with `role = 'admin'` (`isAdmin(user)`).
 * For local development / fresh installs we keep two explicit escape hatches:
 *
 *  - `HACKDEX_ADMIN_OPEN=1` — fully open (no auth). Meant for localhost / dev only.
 *  - bootstrap mode — when the `users` table contains ZERO admins, requests without any
 *    session are allowed so the local MVP workflow (and first-run tooling) keeps working.
 *    Once an admin account exists, an anonymous request is rejected (401) and a signed-in
 *    non-admin user is rejected (403).
 *
 * Session resolution itself lives in `src/lib/auth.ts` (cookie `hackdex_session`,
 * `Authorization: Bearer <token>` or the httpOnly cookie).
 */
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";
import { SESSION_COOKIE, isAdmin, userForSessionToken, userFromRequest, type SessionUser, type UserRole } from "./auth";

export type AdminGateMode = "admin" | "open" | "bootstrap";

export type AdminGateResult =
  | { ok: true; user?: SessionUser; actorLabel: string; mode: AdminGateMode }
  | { ok: false; status: number; error: string };

export function adminOpenMode(): boolean {
  return process.env.HACKDEX_ADMIN_OPEN === "1" || process.env.HACKDEX_ADMIN_OPEN === "true";
}

export function countAdmins(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
}

/**
 * Shared auth check for every `/api/admin/*` route handler.
 *
 * Order of precedence:
 *  1. signed-in admin session → ok (mode "admin", actorLabel = handle)
 *  2. HACKDEX_ADMIN_OPEN=1       → ok (mode "open")
 *  3. signed-in non-admin session → 403
 *  4. no session + zero admins in DB → ok (mode "bootstrap")
 *  5. no session + admins exist   → 401
 */
export function requireAdmin(req: Request): AdminGateResult {
  const db = getDb();
  const user = userFromRequest(db, req);
  if (user && isAdmin(user)) return { ok: true, user, actorLabel: user.handle, mode: "admin" };
  if (adminOpenMode()) return { ok: true, user: user ?? undefined, actorLabel: user ? user.handle : "open-admin", mode: "open" };
  if (user) return { ok: false, status: 403, error: "需要管理员权限" };
  if (countAdmins(db) === 0) return { ok: true, actorLabel: "bootstrap-admin", mode: "bootstrap" };
  return { ok: false, status: 401, error: "需要管理员登录" };
}

/** Resolve the signed-in account from the Next.js request cookie store (server components). */
export async function adminUserFromCookies(): Promise<SessionUser | null> {
  try {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value ?? null;
    return userForSessionToken(getDb(), token);
  } catch {
    return null;
  }
}

export interface AdminPageGate {
  allowed: boolean;
  user: SessionUser | null;
  /** "admin" = signed-in admin; "open" = HACKDEX_ADMIN_OPEN; "bootstrap"/"none" = not allowed. */
  mode: "admin" | "open" | "bootstrap" | "none";
}

/**
 * Page-level gate for `/admin/*` server components. Unlike the API bootstrap mode, pages require
 * an actual admin session (or HACKDEX_ADMIN_OPEN in local dev) so visitors never see the console
 * on a deployed instance; when not allowed the page renders the "需要管理员登录" card.
 */
export async function adminGate(): Promise<AdminPageGate> {
  const user = await adminUserFromCookies();
  if (user && isAdmin(user)) return { allowed: true, user, mode: "admin" };
  if (adminOpenMode()) return { allowed: true, user, mode: "open" };
  let admins = 1;
  try {
    admins = countAdmins(getDb());
  } catch {
    admins = 1;
  }
  return { allowed: false, user, mode: admins === 0 ? "bootstrap" : "none" };
}

/** Pending-queue counts for the admin dashboard and the sub-nav "待处理" badge. */
export interface AdminPendingCounts {
  submissions: number;
  reports: number;
  claims: number;
  corrections: number;
  merges: number;
  total: number;
}

export function pendingCounts(db: DatabaseSync): AdminPendingCounts {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  let submissions = 0, reports = 0, claims = 0, corrections = 0, merges = 0;
  try {
    submissions = one("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'");
    reports = one("SELECT COUNT(*) AS n FROM post_reports WHERE status = 'pending'");
    claims = one("SELECT COUNT(*) AS n FROM claims WHERE status = 'pending'");
    corrections = one("SELECT COUNT(*) AS n FROM corrections WHERE status = 'pending'");
    merges = one("SELECT COUNT(*) AS n FROM merge_candidates WHERE decision = 'pending'");
  } catch {
    /* fresh DB / missing table: treat as zero */
  }
  return { submissions, reports, claims, corrections, merges, total: submissions + reports + claims + corrections + merges };
}

export type { SessionUser, UserRole };

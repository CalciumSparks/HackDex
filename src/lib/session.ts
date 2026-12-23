/**
 * Server-side session helpers shared by route handlers and server components.
 *
 *  - Server components call `getSessionUser()` / `requireUser()` (reads the `hackdex_session`
 *    httpOnly cookie through `next/headers`).
 *  - Route handlers read the raw token from a `Request` with `requestSessionToken(req)` /
 *    `bearerToken(req)`, or resolve the user directly with `userFromRequest(db, req)`.
 *  - Cookies are httpOnly, SameSite=Lax, path "/", 30 days (Secure in production).
 *  - Brute-force helpers wrap `checkMemoryLimit` so only *failed* logins consume the
 *    per-IP / per-identifier budget, and a locked key stays locked even for a valid password
 *    until the window resets.
 */
import crypto from "node:crypto";
import type { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { SESSION_COOKIE, SESSION_DAYS, readCookie, userForSessionToken, type SessionUser } from "./auth";
import { checkMemoryLimit } from "./rateLimit";

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  path: string;
  secure: boolean;
  maxAge?: number;
}

/**
 * Cookie attributes for the session cookie.
 * `remember` (default true) → persistent 30-day cookie; false → browser-session cookie.
 */
export function sessionCookieOptions(remember = true): SessionCookieOptions {
  const opts: SessionCookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  };
  if (remember) opts.maxAge = SESSION_DAYS * 86_400;
  return opts;
}

/** Set the `hackdex_session` cookie on a NextResponse built by a route handler. */
export function setSessionCookie(res: NextResponse, token: string, remember = true): void {
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(remember));
}

/** Expire the `hackdex_session` cookie. */
export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(false), maxAge: 0 });
}

// ---------------------------------------------------------------------------
// Reads from Requests (route handlers / tests)
// ---------------------------------------------------------------------------

/** Raw token from `Authorization: Bearer <token>` (null when absent / malformed). */
export function bearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (!auth) return null;
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m && m[1].trim() ? m[1].trim() : null;
}

/** Raw session token from the cookie header, falling back to a bearer token. */
export function requestSessionToken(req: Request): string | null {
  return readCookie(req.headers.get("cookie"), SESSION_COOKIE) ?? bearerToken(req);
}

// ---------------------------------------------------------------------------
// Reads from cookies() (server components / server actions)
// ---------------------------------------------------------------------------

/** Resolve the signed-in user from the request cookies (Next 16: `cookies()` is async). */
export async function sessionUserFromCookies(): Promise<SessionUser | null> {
  let token: string | null = null;
  try {
    const store = await cookies();
    token = store.get(SESSION_COOKIE)?.value ?? null;
  } catch {
    // Called outside a request scope (e.g. a plain script / test) — treat as signed out.
    return null;
  }
  if (!token) return null;
  return userForSessionToken(getDb(), token);
}

/** Alias kept for readability in server components: `const user = await getSessionUser()`. */
export async function getSessionUser(): Promise<SessionUser | null> {
  return sessionUserFromCookies();
}

/**
 * For server components that need a signed-in user: returns `{ user }` or `null`.
 * Pages render a sign-in prompt / redirect when this returns null.
 */
export async function requireUser(): Promise<{ user: SessionUser } | null> {
  const user = await sessionUserFromCookies();
  return user ? { user } : null;
}

// ---------------------------------------------------------------------------
// Rate-limit helpers for auth endpoints
// ---------------------------------------------------------------------------

/** Short opaque hash so rate-limit keys never hold raw emails / handles / IPs in memory. */
export function hashForRate(v: string): string {
  return crypto.createHash("sha256").update(v).digest("hex").slice(0, 32);
}

export const REGISTER_RATE = { limit: 5, windowMs: 3_600_000 } as const; // 5 registrations / hour / IP
export const LOGIN_FAILURE_RATE = { limit: 10, windowMs: 15 * 60_000 } as const; // 10 failures / 15 min

/** Registration throttle: 5 per IP per hour. Consumes one slot on every call. */
export function registerIpLimit(ip: string): { ok: boolean; retryAfterSeconds: number } {
  const r = checkMemoryLimit(`auth:register:ip:${hashForRate(ip)}`, REGISTER_RATE.limit, REGISTER_RATE.windowMs);
  return { ok: r.ok, retryAfterSeconds: r.retryAfterSeconds };
}

/** Failure-bucket keys for a login attempt: one per IP, one per identifier. */
export function loginFailureKeys(ip: string, identifier: string): string[] {
  return [`auth:login:ip:${hashForRate(ip)}`, `auth:login:id:${hashForRate(identifier.trim().toLowerCase())}`];
}

const lockouts = new Map<string, number>();

/** Seconds remaining on an active lockout for any of the keys (0 when not locked). */
export function loginLockedSeconds(keys: string[]): number {
  const now = Date.now();
  let max = 0;
  for (const k of keys) {
    const until = lockouts.get(k);
    if (!until) continue;
    if (until <= now) {
      lockouts.delete(k);
      continue;
    }
    max = Math.max(max, Math.ceil((until - now) / 1000));
  }
  return max;
}

/** Record a failed login. Once the budget is exhausted the keys stay locked until reset. */
export function recordLoginFailure(keys: string[]): { locked: boolean; retryAfterSeconds: number } {
  let locked = false;
  let retryAfterSeconds = 0;
  for (const k of keys) {
    const r = checkMemoryLimit(k, LOGIN_FAILURE_RATE.limit, LOGIN_FAILURE_RATE.windowMs);
    if (!r.ok) {
      locked = true;
      retryAfterSeconds = Math.max(retryAfterSeconds, r.retryAfterSeconds);
      lockouts.set(k, Date.now() + r.retryAfterSeconds * 1000);
    }
  }
  return { locked, retryAfterSeconds };
}

/** A successful login lifts any active lock marker (the failure counter still decays naturally). */
export function clearLoginFailures(keys: string[]): void {
  for (const k of keys) lockouts.delete(k);
}

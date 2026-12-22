/**
 * Dependency-free notification transport.
 *
 * HackDex does not ship an SMTP client or any mail SDK. Instead, delivery is delegated to a
 * configurable webhook (e.g. an n8n / Zapier / Worker / mail relay endpoint) that accepts
 * JSON `{ to, subject, text }`. When `HACKDEX_WEBHOOK_URL` is not configured the helper
 * degrades gracefully: it logs what *would* have been sent and reports `skipped: true`,
 * so deadline-reminder jobs can run safely in local / CI environments with no transport.
 *
 * Environment:
 *   HACKDEX_WEBHOOK_URL     optional HTTP(S) endpoint; POSTed JSON {to, subject, text}
 *   HACKDEX_WEBHOOK_TOKEN   optional bearer token sent as `Authorization: Bearer <token>`
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
 *                           reserved for a future SMTP transport; currently documented only
 *                           (they are NOT read by sendEmail — the webhook is the only live transport)
 *   NEXT_PUBLIC_SITE_URL    public site origin used to build links in email bodies
 */

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
}

export interface SendEmailResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
}

/** Loose, pragmatic email check — rejects obvious junk, does not try to be RFC 5322. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v.trim());
}

/** Public origin from env, no trailing slash. Falls back to localhost for dev. */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * Deliver an email through the configured webhook, or skip+log when no transport is set.
 * Never throws: transport failures are returned as `{ sent: false, error }`.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const to = typeof input.to === "string" ? input.to.trim() : "";
  const subject = typeof input.subject === "string" ? input.subject.slice(0, 300) : "";
  const text = typeof input.text === "string" ? input.text : "";

  if (!isValidEmail(to)) {
    console.log(`[notify] (skipped, invalid recipient) to=${to || "(empty)"} subject=${subject}`);
    return { sent: false, skipped: true, error: "invalid recipient" };
  }

  const webhook = (process.env.HACKDEX_WEBHOOK_URL ?? "").trim();
  if (!webhook) {
    console.log(`[notify] (skipped, no transport) to=${to} subject=${subject}`);
    return { sent: false, skipped: true };
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = (process.env.HACKDEX_WEBHOOK_TOKEN ?? "").trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers,
      body: JSON.stringify({ to, subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      console.log(`[notify] (failed) to=${to} subject=${subject} status=${res.status}${detail ? ` body=${detail}` : ""}`);
      return { sent: false, error: `webhook responded ${res.status}` };
    }
    console.log(`[notify] (sent via webhook) to=${to} subject=${subject}`);
    return { sent: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.log(`[notify] (failed) to=${to} subject=${subject} error=${msg}`);
    return { sent: false, error: msg };
  }
}

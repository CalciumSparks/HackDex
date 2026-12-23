import type { DatabaseSync } from "node:sqlite";
import { nowIso } from "./db";

/** Append-only admin/moderation audit trail. Never throws into request handlers. */
export interface AuditEntry {
  actorId?: number | null;
  actorLabel?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | number | null;
  detail?: unknown;
  ip?: string | null;
}

export function logAudit(db: DatabaseSync, e: AuditEntry): void {
  try {
    const detail = e.detail === undefined ? null : typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail).slice(0, 2000);
    db.prepare("INSERT INTO audit_log (actor_id, actor_label, action, target_type, target_id, detail, ip, created_at) VALUES (?,?,?,?,?,?,?,?)").run(
      e.actorId ?? null,
      e.actorLabel ?? null,
      e.action,
      e.targetType ?? null,
      e.targetId === null || e.targetId === undefined ? null : String(e.targetId),
      detail,
      e.ip ?? null,
      nowIso(),
    );
  } catch {
    /* audit must never break the request */
  }
}

export interface AuditRow {
  id: number;
  actor_id: number | null;
  actor_label: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  detail: string | null;
  ip: string | null;
  created_at: string;
}

export function listAudit(db: DatabaseSync, limit = 100): AuditRow[] {
  // node:sqlite returns null-prototype rows, which React Server Components refuse to serialize
  // into Client Components — map them to plain objects.
  const rows = db.prepare("SELECT id, actor_id, actor_label, action, target_type, target_id, detail, ip, created_at FROM audit_log ORDER BY id DESC LIMIT ?").all(limit) as unknown as AuditRow[];
  return rows.map((r) => ({ id: r.id, actor_id: r.actor_id ?? null, actor_label: r.actor_label ?? null, action: r.action, target_type: r.target_type ?? null, target_id: r.target_id ?? null, detail: r.detail ?? null, ip: r.ip ?? null, created_at: r.created_at }));
}

/** Insert a user notification (best-effort). */
export function notifyUser(db: DatabaseSync, userId: number, kind: string, title: string, body: string | null = null, link: string | null = null): void {
  try {
    db.prepare("INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES (?,?,?,?,?,?)").run(userId, kind, title, body, link, nowIso());
  } catch {
    /* ignore */
  }
}

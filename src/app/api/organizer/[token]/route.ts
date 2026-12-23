import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { verifyOrganizerToken, applyOrganizerEdit, organizerEditableSnapshot, ORGANIZER_FIELDS, ORGANIZER_FIELD_LABELS } from "@/lib/organizer";
import { getEventBySlug } from "@/lib/search";

export const dynamic = "force-dynamic";

/**
 * Organizer self-service API, authenticated by the raw edit token in the path.
 *   GET   /api/organizer/<token>  → event snapshot + editable fields
 *   PATCH /api/organizer/<token>  → { field: value, ... } applies whitelisted edits
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const db = getDb();
  const auth = verifyOrganizerToken(db, token);
  if (!auth) return NextResponse.json({ ok: false, error: "链接无效、已过期或已吊销" }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const ev = db.prepare("SELECT * FROM events WHERE id = ?").get(auth.eventId) as Parameters<typeof organizerEditableSnapshot>[0] | undefined;
  if (!ev) return NextResponse.json({ ok: false, error: "赛事不存在" }, { status: 404 });

  return NextResponse.json(
    {
      ok: true,
      event: { id: ev.id, slug: ev.slug, title: ev.title, status: ev.merged_into ? "merged" : ev.is_active ? "active" : "inactive", manual_override: !!ev.manual_override },
      organizer: { name: auth.row.organizer_name, email: auth.row.contact_email, expires_at: auth.row.expires_at },
      values: organizerEditableSnapshot(ev),
      fields: ORGANIZER_FIELDS.map((f) => ({ key: f, label: ORGANIZER_FIELD_LABELS[f] })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const db = getDb();
  const auth = verifyOrganizerToken(db, token);
  if (!auth) return NextResponse.json({ ok: false, error: "链接无效、已过期或已吊销" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  // Only accept our own field keys and ignore everything else (never trust the client).
  const patch: Record<string, unknown> = {};
  for (const f of ORGANIZER_FIELDS) if (f in body) patch[f] = body[f];
  if (Object.keys(patch).length === 0) return NextResponse.json({ ok: false, error: "没有可更新的字段" }, { status: 400 });

  const result = applyOrganizerEdit(db, auth.eventId, patch, { organizerName: auth.row.organizer_name, sourceLabel: `主办方自助修改（${auth.row.organizer_name}）` });
  if (result.applied.length === 0 && result.errors.length > 0) {
    return NextResponse.json({ ok: false, applied: [], error: result.errors[0], errors: result.errors }, { status: 422 });
  }
  const ev = getEventBySlug(db, (db.prepare("SELECT slug FROM events WHERE id = ?").get(auth.eventId) as { slug: string }).slug);
  return NextResponse.json(
    { ok: result.errors.length === 0, applied: result.applied, errors: result.errors, event: ev ? { slug: ev.slug, title: ev.title } : null },
    { status: result.errors.length > 0 ? 207 : 200, headers: { "Cache-Control": "no-store" } },
  );
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { CommunityError, createProject, listProjects, type ProjectInput } from "@/lib/community";

export const dynamic = "force-dynamic";

function parseOptionalEventId(v: string | null): number | null | "invalid" {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : "invalid";
}

function parseOptionalLimit(v: string | null): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * GET /api/projects?event_id=&tag=&limit=
 * Published projects, newest first. Never includes owner_token or contact.
 * → { ok: true, items: ProjectView[] }
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const eventId = parseOptionalEventId(sp.get("event_id"));
  if (eventId === "invalid") return NextResponse.json({ ok: false, error: "event_id 无效" }, { status: 400 });
  const tag = sp.get("tag");
  if (tag !== null && tag.length > 80) return NextResponse.json({ ok: false, error: "tag 过长" }, { status: 400 });
  const limit = parseOptionalLimit(sp.get("limit"));

  const db = getDb();
  const items = listProjects(db, { eventId, tag, limit });
  return NextResponse.json({ ok: true, items });
}

/**
 * POST /api/projects — submit a project ("提交作品").
 * Body: { title, team_name?, members?, summary?, repo_url?, demo_url?, cover_image?, tags?, event_id?, contact? }
 * tags: string[] or comma/space separated string (max 10, each ≤ 24 chars).
 * → 201 { ok: true, id, owner_token, message } — store owner_token; it is required for PATCH / DELETE.
 */
export async function POST(req: Request) {
  let body: ProjectInput;
  try {
    body = (await req.json()) as ProjectInput;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  try {
    const db = getDb();
    const { id, owner_token, item } = createProject(db, body);
    return NextResponse.json(
      {
        ok: true,
        id,
        owner_token,
        item,
        message: "作品已发布。请保存下面的 owner_token，之后编辑或删除作品需要用到它。",
      },
      { status: 201 },
    );
  } catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("POST /api/projects failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  CommunityError,
  createTeamPost,
  listTeamPosts,
  type TeamPostInput,
} from "@/lib/community";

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
 * GET /api/teams?event_id=&limit=
 * Open team-up posts on live, not-yet-ended events, newest first.
 * → { ok: true, items: TeamPostView[] }
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const eventId = parseOptionalEventId(sp.get("event_id"));
  if (eventId === "invalid") return NextResponse.json({ ok: false, error: "event_id 无效" }, { status: 400 });
  const limit = parseOptionalLimit(sp.get("limit"));

  const db = getDb();
  const items = listTeamPosts(db, { eventId, limit });
  return NextResponse.json({ ok: true, items });
}

/**
 * POST /api/teams — create a team-up post ("发布组队帖").
 * Body: { event_id, author_name, contact?, role?, skills?, looking_for?, message? }
 * → 201 { ok: true, id, item }
 * Errors: 400 validation, 404 event missing, 429 rate-limited / event board full.
 */
export async function POST(req: Request) {
  let body: TeamPostInput;
  try {
    body = (await req.json()) as TeamPostInput;
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "请求格式不正确" }, { status: 400 });
  }

  try {
    const db = getDb();
    const { id, item } = createTeamPost(db, body);
    return NextResponse.json({ ok: true, id, item }, { status: 201 });
  } catch (e) {
    if (e instanceof CommunityError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("POST /api/teams failed", e);
    return NextResponse.json({ ok: false, error: "服务暂时不可用，请稍后重试" }, { status: 500 });
  }
}

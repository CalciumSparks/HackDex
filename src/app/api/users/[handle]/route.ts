import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeHandle, type UserRow } from "@/lib/auth";

export const dynamic = "force-dynamic";

interface TeamPostRow {
  id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  author_name: string;
  role: string | null;
  skills: string | null;
  looking_for: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

interface ProjectRow {
  id: number;
  title: string;
  team_name: string | null;
  summary: string | null;
  tags: string;
  repo_url: string | null;
  demo_url: string | null;
  event_title: string | null;
  event_slug: string | null;
  created_at: string;
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

/**
 * GET /api/users/[handle] — public profile (never exposes email / password / token).
 * → 200 { ok: true, user: { handle, display_name, bio, city, skills, website, created_at, role },
 *         stats: { teamPosts, projects, comments },
 *         posts: { teamPosts: [...open 20], projects: [...published 20] } }
 * 404 when the handle is unknown.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ handle: string }> }) {
  const { handle: raw } = await ctx.params;
  const handle = normalizeHandle(raw ?? "");
  const db = getDb();
  const u = db.prepare("SELECT * FROM users WHERE lower(handle) = ?").get(handle) as unknown as UserRow | undefined;
  if (!u) return NextResponse.json({ ok: false, error: "用户不存在" }, { status: 404 });

  const teamPosts = db
    .prepare(
      `SELECT tp.id, tp.event_id, e.title AS event_title, e.slug AS event_slug, tp.author_name, tp.role, tp.skills, tp.looking_for, tp.message, tp.status, tp.created_at
       FROM team_posts tp JOIN events e ON e.id = tp.event_id
       WHERE tp.user_id = ? AND tp.status = 'open'
       ORDER BY tp.created_at DESC, tp.id DESC LIMIT 20`,
    )
    .all(u.id) as unknown as TeamPostRow[];

  const projects = db
    .prepare(
      `SELECT p.id, p.title, p.team_name, p.summary, p.tags, p.repo_url, p.demo_url,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.title END AS event_title,
              CASE WHEN e.id IS NOT NULL AND e.is_active = 1 AND e.merged_into IS NULL THEN e.slug END AS event_slug,
              p.created_at
       FROM projects p LEFT JOIN events e ON e.id = p.event_id
       WHERE p.user_id = ? AND p.status = 'published'
       ORDER BY p.created_at DESC, p.id DESC LIMIT 20`,
    )
    .all(u.id) as unknown as ProjectRow[];

  const teamPostCount = (db.prepare("SELECT COUNT(*) AS n FROM team_posts WHERE user_id = ? AND status = 'open'").get(u.id) as { n: number }).n;
  const projectCount = (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE user_id = ? AND status = 'published'").get(u.id) as { n: number }).n;
  const commentCount = (db.prepare("SELECT COUNT(*) AS n FROM post_comments WHERE user_id = ? AND status = 'published'").get(u.id) as { n: number }).n;

  return NextResponse.json({
    ok: true,
    user: {
      handle: u.handle,
      display_name: u.display_name,
      bio: u.bio,
      city: u.city,
      skills: u.skills,
      website: u.website,
      created_at: u.created_at,
      role: u.role === "admin" ? "admin" : "user",
    },
    stats: { teamPosts: teamPostCount, projects: projectCount, comments: commentCount },
    posts: {
      teamPosts: teamPosts.map((p) => ({
        id: p.id,
        event_id: p.event_id,
        event_title: p.event_title,
        event_slug: p.event_slug,
        author_name: p.author_name,
        role: p.role,
        skills: p.skills,
        looking_for: p.looking_for,
        message: p.message,
        status: p.status,
        created_at: p.created_at,
      })),
      projects: projects.map((p) => ({
        id: p.id,
        title: p.title,
        team_name: p.team_name,
        summary: p.summary,
        tags: parseTags(p.tags),
        repo_url: p.repo_url,
        demo_url: p.demo_url,
        event_title: p.event_title,
        event_slug: p.event_slug,
        created_at: p.created_at,
      })),
    },
  });
}

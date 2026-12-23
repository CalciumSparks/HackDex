import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Legacy /admin/teams URL — team-post moderation now lives in the unified
 * `/admin/posts` console (content tab). Kept as a permanent redirect so old bookmarks keep working.
 */
export default function LegacyAdminTeamsPage() {
  redirect("/admin/posts?tab=content");
}

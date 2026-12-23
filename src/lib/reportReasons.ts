/**
 * Client-safe mirror of the report reasons defined in `src/lib/posts.ts`.
 * Kept separate so client components never import the server-only moderation module.
 */

export type ReportTargetType = "team_post" | "project" | "comment";

export const REPORT_REASONS = [
  { key: "spam", label: "垃圾广告" },
  { key: "abuse", label: "骚扰 / 不当内容" },
  { key: "fake", label: "虚假信息 / 诈骗" },
  { key: "off_topic", label: "与赛事无关" },
  { key: "other", label: "其他" },
] as const;

export type ReportReasonKey = (typeof REPORT_REASONS)[number]["key"];

export const REPORT_REASON_KEYS: ReportReasonKey[] = REPORT_REASONS.map((r) => r.key);

/** Chinese label for a reason key (falls back to the key itself). */
export function reportReasonLabel(r: string): string {
  const hit = REPORT_REASONS.find((x) => x.key === r);
  return hit ? hit.label : r;
}

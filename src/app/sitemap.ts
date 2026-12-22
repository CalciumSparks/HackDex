import type { MetadataRoute } from "next";
import { getDb } from "@/lib/db";
import { CATEGORIES } from "@/lib/taxonomy";

export const dynamic = "force-dynamic";

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export default function sitemap(): MetadataRoute.Sitemap {
  const db = getDb();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "hourly", priority: 1 },
    { url: `${BASE}/calendar`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE}/map`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE}/sources`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
  ];
  for (const c of CATEGORIES) {
    entries.push({ url: `${BASE}/?category=${c.slug}`, lastModified: now, changeFrequency: "daily", priority: 0.7 });
  }
  const rows = db
    .prepare("SELECT slug, updated_at FROM events WHERE is_active = 1 AND merged_into IS NULL ORDER BY COALESCE(start_date, '9999') ASC")
    .all() as { slug: string; updated_at: string }[];
  for (const r of rows) {
    entries.push({ url: `${BASE}/events/${r.slug}`, lastModified: new Date(r.updated_at), changeFrequency: "daily", priority: 0.7 });
  }
  return entries;
}

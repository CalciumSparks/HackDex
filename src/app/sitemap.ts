import type { MetadataRoute } from "next";
import { getDb } from "@/lib/db";
import { CATEGORIES } from "@/lib/taxonomy";
import { COUNTRIES } from "@/lib/geo";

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
    entries.push({ url: `${BASE}/topics/${c.slug}`, lastModified: now, changeFrequency: "daily", priority: 0.8 });
    entries.push({ url: `${BASE}/?category=${c.slug}`, lastModified: now, changeFrequency: "daily", priority: 0.6 });
  }
  entries.push({ url: `${BASE}/landing`, lastModified: now, changeFrequency: "weekly", priority: 0.6 });
  entries.push({ url: `${BASE}/reports`, lastModified: now, changeFrequency: "daily", priority: 0.8 });
  entries.push({ url: `${BASE}/teams`, lastModified: now, changeFrequency: "daily", priority: 0.7 });
  entries.push({ url: `${BASE}/projects`, lastModified: now, changeFrequency: "daily", priority: 0.7 });
  entries.push({ url: `${BASE}/api/docs`, lastModified: now, changeFrequency: "weekly", priority: 0.6 });
  const periods = db.prepare("SELECT period_key, MAX(created_at) AS created FROM digest_runs WHERE kind = 'monthly' GROUP BY period_key").all() as { period_key: string; created: string }[];
  for (const p of periods) entries.push({ url: `${BASE}/reports/${p.period_key}`, lastModified: new Date(p.created), changeFrequency: "daily", priority: 0.7 });
  const projRows = db.prepare("SELECT id, created_at FROM projects WHERE status = 'published' ORDER BY id DESC LIMIT 500").all() as { id: number; created_at: string }[];
  for (const p of projRows) entries.push({ url: `${BASE}/projects/${p.id}`, lastModified: new Date(p.created_at), changeFrequency: "weekly", priority: 0.5 });
  entries.push({ url: `${BASE}/feeds`, lastModified: now, changeFrequency: "weekly", priority: 0.7 });
  const rows = db
    .prepare("SELECT slug, updated_at FROM events WHERE is_active = 1 AND merged_into IS NULL ORDER BY COALESCE(start_date, '9999') ASC")
    .all() as { slug: string; updated_at: string }[];
  for (const r of rows) {
    entries.push({ url: `${BASE}/events/${r.slug}`, lastModified: new Date(r.updated_at), changeFrequency: "daily", priority: 0.7 });
  }
  // Programmatic landing pages: only combinations that actually have live events.
  const cityRows = db.prepare("SELECT city, COUNT(*) AS n, MAX(updated_at) AS updated FROM events WHERE is_active = 1 AND merged_into IS NULL AND city IS NOT NULL GROUP BY city").all() as { city: string; n: number; updated: string }[];
  for (const c of cityRows) entries.push({ url: `${BASE}/cities/${encodeURIComponent(c.city)}`, lastModified: new Date(c.updated), changeFrequency: "daily", priority: 0.75 });
  const countryRows = db.prepare("SELECT country_code, COUNT(*) AS n, MAX(updated_at) AS updated FROM events WHERE is_active = 1 AND merged_into IS NULL AND country_code IS NOT NULL GROUP BY country_code").all() as { country_code: string; n: number; updated: string }[];
  for (const c of countryRows) entries.push({ url: `${BASE}/countries/${c.country_code.toLowerCase()}`, lastModified: new Date(c.updated), changeFrequency: "daily", priority: 0.75 });
  void COUNTRIES;
  return entries;
}

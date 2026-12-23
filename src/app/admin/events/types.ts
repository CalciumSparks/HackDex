/** Shared row shape for the admin event list (returned by GET /api/admin/events). */
export interface AdminEventListItem {
  id: number;
  slug: string;
  title: string;
  organizer: string | null;
  mode: string;
  city: string | null;
  country_code: string | null;
  start_date: string | null;
  end_date: string | null;
  reg_deadline: string | null;
  is_active: number;
  featured: number;
  manual_override: number;
  merged_into: number | null;
  source_count: number;
  quality_score: number | null;
  official_url: string | null;
  prize_raw: string | null;
  cost: string;
  fee_raw: string | null;
  fee_amount: number | null;
  fee_currency: string | null;
  curated_note: string | null;
  updated_at: string;
  sources: string | null;
}

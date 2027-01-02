import type { SupabaseClient } from "@supabase/supabase-js";

import { cleanHours, type BookingResource, type BookingSettings } from "./core";

export type BookingConfig = { settings: BookingSettings; resources: BookingResource[] };

/**
 * A site's booking setup, or null when booking is off, empty, or unreadable (for example before
 * migration 044 is applied), so public pages never break over it.
 */
export async function loadBookingConfig(db: SupabaseClient, siteId: string): Promise<BookingConfig | null> {
  const [settings, resources] = await Promise.all([
    db.from("booking_settings").select("*").eq("site_id", siteId).maybeSingle(),
    db.from("booking_resources")
      .select("id, kind, name, description, price_kobo, duration_minutes, capacity, max_guests, photo")
      .eq("site_id", siteId).eq("active", true).order("position").order("created_at"),
  ]);
  if (settings.error || resources.error || !settings.data?.enabled || !resources.data?.length) return null;
  const s = settings.data as BookingSettings;
  return {
    settings: { ...s, hours: cleanHours(s.hours) },
    resources: (resources.data as BookingResource[]).map((r) => ({ ...r, price_kobo: Number(r.price_kobo) })),
  };
}

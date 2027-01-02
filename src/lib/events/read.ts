import type { SupabaseClient } from "@supabase/supabase-js";

import type { SiteEvent } from "./core";

type TypeRow = { id: string; event_id: string; name: string; note: string; price_kobo: number | string; capacity: number | null };

/** How many events a site keeps showing, latest first. */
const KEEP = 60;

/**
 * A site's events with what is left of each ticket, for the public pages (service client) and the live
 * editor (the signed-in member). Null when events are off, or the tables aren't there yet (migration 053),
 * so pages never break over them.
 */
export async function readSiteEvents(db: SupabaseClient, siteId: string): Promise<SiteEvent[] | null> {
  const settings = await db.from("event_settings").select("enabled").eq("site_id", siteId).maybeSingle();
  if (settings.error || !settings.data?.enabled) return null;
  const [events, types, taken] = await Promise.all([
    db.from("events").select("id, slug, name, description, starts_at, ends_at, venue, address, photo")
      .eq("site_id", siteId).eq("active", true).order("starts_at", { ascending: false }).limit(KEEP),
    db.from("event_ticket_types").select("id, event_id, name, note, price_kobo, capacity").eq("site_id", siteId).eq("active", true).order("position"),
    db.rpc("event_tickets_taken", { p_site: siteId }),
  ]);
  if (events.error || types.error || taken.error) return null;
  const used = new Map(((taken.data ?? []) as Array<{ ticket_type_id: string; taken: number | string }>).map((r) => [r.ticket_type_id, Number(r.taken)]));
  return (events.data as Array<Omit<SiteEvent, "tickets">>).map((e) => ({
    ...e,
    tickets: (types.data as TypeRow[]).filter((t) => t.event_id === e.id).map((t) => ({
      id: t.id, name: t.name, note: t.note, price_kobo: Number(t.price_kobo),
      left: t.capacity === null ? null : Math.max(0, t.capacity - (used.get(t.id) ?? 0)),
    })),
  }));
}

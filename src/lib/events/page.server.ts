import type { Metadata } from "next";

import { loadPublicSite, type PublicSiteContext, type SiteLookup } from "@/lib/publicSite.server";

import { eventOver, formatEventWhen, parseEventsPath, placeOf, type EventPay, type SiteEvent } from "./core";
import { eventPayment, loadSiteEvents } from "./load.server";

export type EventsPageContext = { ctx: PublicSiteContext; now: number } & (
  | { kind: "list"; events: SiteEvent[] }
  | { kind: "event"; event: SiteEvent; pay: EventPay }
  | { kind: "order"; reference: string }
);

/** Null (=> 404) when the site shows no events, or not this one. Tickets already bought always open. */
export async function loadEventsPage(by: SiteLookup, value: string, path: string[] | undefined): Promise<EventsPageContext | null> {
  const view = parseEventsPath(path);
  const ctx = view && (await loadPublicSite(by, value));
  if (!ctx) return null;
  const base = { ctx, now: Date.now() };
  if (view.kind === "order") return { ...base, ...view };
  const { site, profile } = ctx.siteData;
  const events = await loadSiteEvents(site.id);
  if (!events?.length) return null;
  if (view.kind === "list") return { ...base, kind: "list", events };
  const event = events.find((e) => e.slug === view.slug);
  if (!event) return null;
  const sells = !eventOver(event, base.now) && event.tickets.some((t) => t.price_kobo > 0);
  return { ...base, kind: "event", event, pay: sells ? await eventPayment(site.id, profile.whatsapp) : null };
}

export function buildEventsMetadata(r: EventsPageContext): Metadata {
  const business = r.ctx.siteData.profile.business_name;
  if (r.kind === "order") return { title: `Your tickets | ${business}`, robots: { index: false, follow: false } };
  const host = r.ctx.canonicalHost;
  const at = (path: string) => (host ? { canonical: `https://${host}${path}` } : undefined);
  if (r.kind === "list") return { title: `Events | ${business}`, description: `Upcoming events from ${business}.`, alternates: at("/events") };
  const { event } = r;
  const description = (event.description.replace(/\s+/g, " ").trim() || [formatEventWhen(event.starts_at, event.ends_at), placeOf(event)].filter(Boolean).join(", ")).slice(0, 155);
  return {
    title: `${event.name} | ${business}`, description, alternates: at(`/events/${event.slug}`),
    openGraph: { title: event.name, description, ...(event.photo && { images: [event.photo] }) },
  };
}

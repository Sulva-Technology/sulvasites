import { createElement, type ReactNode } from "react";
import { notFound } from "next/navigation";

import JsonLd from "@/components/seo/JsonLd";
import InsightsBeacon from "@/components/site/InsightsBeacon";
import { EVENTS_NAV_KEY, eventJsonLd } from "@/lib/events/core";
import { eventsHero } from "@/lib/events/hero";
import type { EventsPageContext } from "@/lib/events/page.server";
import { loadNavPages, loadSharedPages } from "@/lib/publicSite.server";
import { loadPublicShop } from "@/lib/shop/loadPublicShop.server";
import { templateSupportsShop } from "@/templates/meta";
import { getTemplate } from "@/templates/registry";
import { blogThemeVars } from "@/templates/shared/blog/theme";
import EventOrder from "@/templates/shared/events/EventOrder";
import { EventDetail, EventsIndex } from "@/templates/shared/events/EventsPage";
import { InboxSiteProvider } from "@/templates/shared/inbox";

/** /events, /events/<name> and /events/order/<reference>, inside the site's own design. */
export default async function PublicEventsPage(r: EventsPageContext) {
  const { ctx } = r;
  const { site, profile } = ctx.siteData;
  const Template = getTemplate(site.template_key);
  if (!Template) notFound();
  const [navPages, shared, shop] = await Promise.all([
    loadNavPages(site.id, site.template_key), loadSharedPages(ctx), templateSupportsShop(site.template_key) ? loadPublicShop(site.id) : null,
  ]);
  let body: ReactNode;
  if (r.kind === "list") body = <EventsIndex events={r.events} baseUrl={ctx.baseUrl} now={r.now} />;
  else if (r.kind === "event") body = <EventDetail event={r.event} baseUrl={ctx.baseUrl} siteId={site.id} pay={r.pay} now={r.now} />;
  else body = <EventOrder siteId={site.id} reference={r.reference} baseUrl={ctx.baseUrl} profile={profile} />;

  return (
    <>
      {r.kind === "event" ? (
        <JsonLd data={eventJsonLd(r.event, { url: ctx.canonicalHost ? `https://${ctx.canonicalHost}/events/${r.event.slug}` : undefined, organizer: profile.business_name, now: r.now })} />
      ) : null}
      <InsightsBeacon siteId={site.id} />
      <InboxSiteProvider siteId={site.id}>
        {createElement(Template, {
          site, profile, pages: shared.core, currentPage: null, baseUrl: ctx.baseUrl,
          pageOverride: eventsHero(r.kind === "event" ? r.event : r.kind, profile.business_name),
          navPages, currentExtraKey: EVENTS_NAV_KEY, shop: shop ?? undefined,
          slot: <div style={blogThemeVars(site.template_key)}>{body}</div>,
        })}
      </InboxSiteProvider>
    </>
  );
}

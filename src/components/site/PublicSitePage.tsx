import { createElement } from "react";
import { notFound } from "next/navigation";
import JsonLd from "@/components/seo/JsonLd";

import InsightsBeacon from "@/components/site/InsightsBeacon";
import { loadBusinessItems, loadHiddenBusinessSections } from "@/lib/businessData/load.server";
import { bookingHref, withBookingLinks } from "@/lib/booking/links";
import { mergeBusinessData } from "@/lib/businessData/merge";
import type { PageData } from "@/lib/pageSchema";
import { hasBlocks, publicPage, withoutIdleBlocks } from "@/lib/publicContent";
import {
  buildStructuredData,
  loadNavPages,
  loadSharedPages,
  type PublicPage,
  type PublicSiteContext,
} from "@/lib/publicSite.server";
import { loadBookingConfig } from "@/lib/booking/config";
import { splitEvents } from "@/lib/events/core";
import { loadSiteEvents } from "@/lib/events/load.server";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { loadPublicShop } from "@/lib/shop/loadPublicShop.server";
import { loadPublicBlog } from "@/lib/blog/load.server";
import { templateIsBlogFirst, templateSupportsShop } from "@/templates/meta";
import { SiteBlocksProvider } from "@/templates/shared/blocks/SiteBlocks";
import { InboxSiteProvider } from "@/templates/shared/inbox";
import { getTemplate } from "@/templates/registry";

/** What the "Upcoming events" and "Book now" blocks show. Only read for a page that has one. */
async function loadBlocks(siteId: string) {
  const db = requireServiceClient();
  const [events, booking] = await Promise.all([loadSiteEvents(siteId), db ? loadBookingConfig(db, siteId) : null]);
  return { events: splitEvents(events ?? [], Date.now()).upcoming, booking };
}

/** Renders a public site page (JSON-LD + the site's template) for any route. */
export default async function PublicSitePage({
  ctx,
  page,
}: {
  ctx: PublicSiteContext;
  page: PublicPage;
}) {
  const { siteData } = ctx;
  const Template = getTemplate(siteData.site.template_key);
  if (!Template) notFound();
  const { id: siteId, template_key: templateKey } = siteData.site;
  const [shared, navPages, shop, blog, items, hiddenSections] = await Promise.all([
    loadSharedPages(ctx),
    loadNavPages(siteId, templateKey),
    templateSupportsShop(templateKey) ? loadPublicShop(siteId) : null,
    templateIsBlogFirst(templateKey) ? loadPublicBlog(siteId, templateKey) : null,
    loadBusinessItems(siteId, templateKey),
    loadHiddenBusinessSections(siteId),
  ]);
  const current = page.kind === "extra" ? (shared.extra.get(page.key) ?? page.data) : shared.core[page.key];
  const blocks = hasBlocks(current) ? await loadBlocks(siteId) : { events: [], booking: null };
  const live = { events: blocks.events.length > 0, booking: !!blocks.booking };
  const mergeOpts = { templateKey, hiddenSections, homeTeaser: navPages.length > 0 };
  const book = bookingHref(ctx.baseUrl, navPages);
  // Blank items and empty sections are dropped last, so a design's editor hints never reach visitors.
  const shown = (data: PageData, pageKey: string | null) =>
    publicPage(withBookingLinks(mergeBusinessData(withoutIdleBlocks(data, live), items, { ...mergeOpts, pageKey }), book));
  const pages = {
    home: shown(shared.core.home, "home"),
    about: shown(shared.core.about, "about"),
    contact: shown(shared.core.contact, "contact"),
  };
  const pageOverride = page.kind === "extra" ? shown(shared.extra.get(page.key) ?? page.data, null) : undefined;

  return (
    <>
      <JsonLd data={buildStructuredData(ctx, page)} />
      <InsightsBeacon siteId={siteData.site.id} />
      {/* createElement: the template is picked from a static registry, not created per render. */}
      <InboxSiteProvider siteId={siteData.site.id}>
      <SiteBlocksProvider value={{ templateKey, baseUrl: ctx.baseUrl, siteId, ...blocks }}>
      {createElement(Template, {
        site: siteData.site,
        profile: siteData.profile,
        pages,
        currentPage: page.kind === "core" ? page.key : null,
        baseUrl: ctx.baseUrl,
        pageOverride,
        navPages,
        currentExtraKey: page.kind === "extra" ? page.key : null,
        shop: shop ?? undefined,
        blog: blog ?? undefined,
      })}
      </SiteBlocksProvider>
      </InboxSiteProvider>
    </>
  );
}

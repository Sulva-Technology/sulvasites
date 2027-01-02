import { createElement } from "react";
import { notFound } from "next/navigation";
import JsonLd from "@/components/seo/JsonLd";

import InsightsBeacon from "@/components/site/InsightsBeacon";
import { loadBusinessItems, loadHiddenBusinessSections } from "@/lib/businessData/load.server";
import { bookingHref, withBookingLinks } from "@/lib/booking/links";
import { mergeBusinessData } from "@/lib/businessData/merge";
import type { PageData } from "@/lib/pageSchema";
import { publicPage } from "@/lib/publicContent";
import {
  buildStructuredData,
  loadNavPages,
  loadSharedPages,
  type PublicPage,
  type PublicSiteContext,
} from "@/lib/publicSite.server";
import { loadPublicShop } from "@/lib/shop/loadPublicShop.server";
import { loadPublicBlog } from "@/lib/blog/load.server";
import { templateIsBlogFirst, templateSupportsShop } from "@/templates/meta";
import { InboxSiteProvider } from "@/templates/shared/inbox";
import { getTemplate } from "@/templates/registry";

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
  const mergeOpts = { templateKey, hiddenSections, homeTeaser: navPages.length > 0 };
  const book = bookingHref(ctx.baseUrl, navPages);
  // Blank items and empty sections are dropped last, so a design's editor hints never reach visitors.
  const shown = (data: PageData, pageKey: string | null) =>
    publicPage(withBookingLinks(mergeBusinessData(data, items, { ...mergeOpts, pageKey }), book));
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
      </InboxSiteProvider>
    </>
  );
}

import { createElement } from "react";
import { notFound } from "next/navigation";
import Script from "next/script";

import InsightsBeacon from "@/components/site/InsightsBeacon";
import { loadBusinessItems, loadHiddenBusinessSections } from "@/lib/businessData/load.server";
import { mergeBusinessData } from "@/lib/businessData/merge";
import { serializeJsonLd } from "@/lib/jsonLd";
import {
  buildStructuredData,
  loadNavPages,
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
  const [navPages, shop, blog, items, hiddenSections] = await Promise.all([
    loadNavPages(siteId, templateKey),
    templateSupportsShop(templateKey) ? loadPublicShop(siteId) : null,
    templateIsBlogFirst(templateKey) ? loadPublicBlog(siteId, templateKey) : null,
    loadBusinessItems(siteId, templateKey),
    loadHiddenBusinessSections(siteId),
  ]);
  const mergeOpts = { templateKey, hiddenSections, homeTeaser: navPages.length > 0 };
  const pages = {
    home: mergeBusinessData(siteData.pages.home, items, { ...mergeOpts, pageKey: "home" }),
    about: mergeBusinessData(siteData.pages.about, items, { ...mergeOpts, pageKey: "about" }),
    contact: mergeBusinessData(siteData.pages.contact, items, { ...mergeOpts, pageKey: "contact" }),
  };
  const pageOverride = page.kind === "extra" ? mergeBusinessData(page.data, items, { ...mergeOpts, pageKey: null }) : undefined;

  const schemaId =
    page.kind === "extra"
      ? `p-${page.key}-schema`
      : page.key === "home"
        ? "organization-schema"
        : `${page.key}-schema`;

  return (
    <>
      <Script
        id={schemaId}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(buildStructuredData(ctx, page)),
        }}
      />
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

import { createElement } from "react";
import { notFound } from "next/navigation";

import InsightsBeacon from "@/components/site/InsightsBeacon";
import { BOOKING_NAV_KEY, type BookingPageContext } from "@/lib/booking/page.server";
import { loadNavPages, loadSharedPages } from "@/lib/publicSite.server";
import { loadPublicShop } from "@/lib/shop/loadPublicShop.server";
import { templateSupportsShop } from "@/templates/meta";
import { getTemplate } from "@/templates/registry";
import { blogThemeVars } from "@/templates/shared/blog/theme";
import BookingWidget from "@/templates/shared/booking/BookingWidget";
import { InboxSiteProvider } from "@/templates/shared/inbox";

/** The /book page: the booking form inside the site's template, under its own hero. */
export default async function PublicBookingPage({ ctx, config }: BookingPageContext) {
  const { siteData } = ctx;
  const { id, template_key: templateKey } = siteData.site;
  const Template = getTemplate(templateKey);
  if (!Template) notFound();
  const [navPages, shared] = await Promise.all([loadNavPages(id, templateKey), loadSharedPages(ctx)]);
  const shop = templateSupportsShop(templateKey) ? await loadPublicShop(id) : null;
  const rooms = config.resources.every((r) => r.kind === "room");
  const headline = rooms ? "Book your stay" : "Book online";
  const subtext = `Choose a ${rooms ? "room and your dates" : "time that works for you"} with ${siteData.profile.business_name}.`;

  return (
    <>
      <InsightsBeacon siteId={id} />
      <InboxSiteProvider siteId={id}>
        {createElement(Template, {
          site: siteData.site,
          profile: siteData.profile,
          pages: shared.core,
          currentPage: null,
          baseUrl: ctx.baseUrl,
          pageOverride: { seo: { title: headline, description: subtext }, sections: [{ type: "hero", headline, subtext, ctaText: "", ctaHref: "" }] },
          navPages,
          currentExtraKey: BOOKING_NAV_KEY,
          shop: shop ?? undefined,
          slot: <BookingWidget siteId={id} settings={config.settings} resources={config.resources} style={blogThemeVars(templateKey)} />,
        })}
      </InboxSiteProvider>
    </>
  );
}

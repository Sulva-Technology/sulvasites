import { BLOG_NAV_KEY, blogLabelFor } from "@/lib/blog/blogPath";
import { EVENTS_NAV_KEY } from "@/lib/events/core";
import { labelForPageKey, sortPageKeys } from "@/templates/pagePresets";
import type { NavPage } from "@/templates/registry";

/** The site menu's extra entries: published pages in the design's order, then the blog, the booking page and the events page. The owner's own order wins; links it does not name come after. */
export function navPagesFrom(templateKey: string, keys: string[], has: { blog: boolean; booking: boolean; events?: boolean }, order: string[] | null = null): NavPage[] {
  const pages: NavPage[] = sortPageKeys(templateKey, keys)
    .filter((key) => !(has.blog && key === BLOG_NAV_KEY))
    // The real booking page replaces a text-only "Book" page in the menu.
    .filter((key) => !(has.booking && key === "book"))
    .map((key) => ({ key, label: labelForPageKey(templateKey, key) }));
  if (has.blog) pages.push({ key: BLOG_NAV_KEY, label: blogLabelFor(templateKey), href: "/blog" });
  if (has.booking) pages.push({ key: "booking", label: "Book", href: "/book" });
  if (has.events) pages.push({ key: EVENTS_NAV_KEY, label: "Events", href: "/events" });
  if (!order?.length) return pages;
  const place = (p: NavPage) => (order.indexOf(p.key) + 1 || order.length + 1);
  return pages.sort((a, b) => place(a) - place(b));
}

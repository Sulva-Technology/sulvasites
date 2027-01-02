import { BLOG_NAV_KEY, blogLabelFor } from "@/lib/blog/blogPath";
import { labelForPageKey, sortPageKeys } from "@/templates/pagePresets";
import type { NavPage } from "@/templates/registry";

/** The site menu's extra entries: published pages in the design's order, then the blog and the booking page. The owner's own order wins; links it does not name come after. */
export function navPagesFrom(templateKey: string, keys: string[], has: { blog: boolean; booking: boolean }, order: string[] | null = null): NavPage[] {
  const pages: NavPage[] = sortPageKeys(templateKey, keys)
    .filter((key) => !(has.blog && key === BLOG_NAV_KEY))
    // The real booking page replaces a text-only "Book" page in the menu.
    .filter((key) => !(has.booking && key === "book"))
    .map((key) => ({ key, label: labelForPageKey(templateKey, key) }));
  if (has.blog) pages.push({ key: BLOG_NAV_KEY, label: blogLabelFor(templateKey), href: "/blog" });
  if (has.booking) pages.push({ key: "booking", label: "Book", href: "/book" });
  if (!order?.length) return pages;
  const place = (p: NavPage) => (order.indexOf(p.key) + 1 || order.length + 1);
  return pages.sort((a, b) => place(a) - place(b));
}

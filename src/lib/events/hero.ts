import type { PageData } from "../pageSchema.ts";
import { formatEventWhen, placeOf, type SiteEvent } from "./core.ts";

/** The banner each design draws over its events pages. */
export function eventsHero(view: SiteEvent | "list" | "order", business: string): PageData {
  const [headline, subtext] =
    view === "list" ? ["Events", `What's coming up at ${business}.`]
    : view === "order" ? ["Your tickets", `From ${business}.`]
    : [view.name, [formatEventWhen(view.starts_at, view.ends_at), placeOf(view)].filter(Boolean).join(". ")];
  return { seo: { title: headline!, description: subtext! }, sections: [{ type: "hero", headline: headline!, subtext: subtext!, ctaText: "", ctaHref: "" }] };
}

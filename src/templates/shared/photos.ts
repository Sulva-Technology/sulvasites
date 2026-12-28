// Pictures a section can have of its own. Designs used to borrow all of these from the site's galleries,
// so the owner had no way to choose the banner picture or a project's picture directly.
// Pure; relative imports only (Node test runner).
import type { Section, SectionImage } from "../../lib/pageSchema.ts";
import { isVideoUrl } from "../../lib/media.ts";
import { photoKey } from "../../lib/photoFocus.ts";

export type Photo = { url: string; alt: string };

export function ownImage(section: { image?: SectionImage } | null | undefined): Photo | null {
  const url = section?.image?.url?.trim();
  return url ? { url, alt: section?.image?.alt ?? "" } : null;
}

/**
 * The photo pool for a hero. Home heroes take their main picture from the start of the pool and may show
 * more behind it; other pages pick from further along, so there the owner's picture is the whole pool.
 */
export function heroPhotos(section: { image?: SectionImage }, photos: Photo[], home: boolean): Photo[] {
  const own = ownImage(section);
  if (!own) return photos;
  return home ? [own, ...photos.filter((p) => photoKey(p.url) !== photoKey(own.url))] : [own];
}

/** An item's own picture (a video, which only Atelier plays, does not count), else the one the design would borrow. */
export function itemPhoto(item: { photoUrl?: string } | undefined, borrowed: Photo | null | undefined): Photo | null {
  const url = item?.photoUrl?.trim();
  return url && !isVideoUrl(url) ? { url, alt: "" } : (borrowed ?? null);
}

/** Where a section stands: heroes only show a picture on some pages, and mostly only at the top. */
export type SectionPlace = { page: "home" | "about" | "contact" | "extra"; first: boolean };

export function sectionPlace(pageKey: string, extra: boolean, index: number): SectionPlace {
  return { page: extra ? "extra" : pageKey === "about" || pageKey === "contact" ? pageKey : "home", first: index === 0 };
}

// Checked against the designs themselves in tests/ownPictures.test.mjs.
const HERO_PICTURES: Record<SectionPlace["page"], string> = {
  home: "t1 t2 t3 t5 t6 t7 t8 t9 t10 t11 t12 t13 t14 t15 t16 t18 t19 t20 t21 t22 t23 t24",
  about: "t1 t2 t3 t5 t6 t7 t8 t9 t10 t11 t12 t13 t14 t15 t16 t17 t18 t19 t20 t21 t22 t23 t24",
  contact: "t6 t15 t18 t19 t20 t21 t22 t23 t24",
  extra: "t2 t7 t8 t9 t10 t11 t12 t13 t14 t15 t16 t18 t19 t20 t21 t22 t23 t24",
};
const SECTION_PICTURES: Partial<Record<Section["type"], string>> = { values: "t8 t14 t19 t20 t21 t22 t23 t24", richtext: "t5 t19 t20 t21 t22 t23 t24", testimonials: "t14 t19 t20 t21 t22 t23 t24" };
const ITEM_PICTURES: Partial<Record<Section["type"], string>> = {
  use_cases: "t1 t2 t3 t6 t7 t8 t9 t11 t12 t13 t14 t15 t16 t19 t20 t21 t22 t23 t24",
  services: "t14 t19 t20 t21 t22 t23 t24",
};
/** Designs whose lower banners carry a picture as well as the one at the top. */
const EVERY_HERO = "t18 t19 t20 t21 t22 t23 t24";
const lists = (designs: string | undefined, templateKey: string) => !!designs?.split(" ").includes(templateKey);

/** Whether this design shows a picture for the section as a whole. */
export function hasSectionPicture(templateKey: string, type: Section["type"], place: SectionPlace): boolean {
  if (type !== "hero") return lists(SECTION_PICTURES[type], templateKey);
  return (place.first || lists(EVERY_HERO, templateKey)) && lists(HERO_PICTURES[place.page], templateKey);
}

/** Whether a section left without a picture shows one from the gallery. The glass shops keep a text section to its words. */
export function borrowsPicture(templateKey: string, type: Section["type"]): boolean {
  return type !== "richtext" || templateKey === "t5";
}

/** Whether this design shows a picture on that item of the section. */
export function hasItemPictures(templateKey: string, type: Section["type"], item = 0): boolean {
  // Dispatch (t2) pictures its lead story only.
  return lists(ITEM_PICTURES[type], templateKey) && (templateKey !== "t2" || item === 0);
}

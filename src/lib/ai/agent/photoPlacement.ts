// Puts an owner's attached photo on a page: in place of a picture that is there, beside the others, or
// as the page's first picture. A banner with no picture of its own shows the first gallery photo on the
// page, so "replace my homepage picture" means the banner's own picture, else that first one.
// Works from the file's address alone: no model has to be able to see the photo.
// Pure; relative imports only (Node test runner).
import { isVideoUrl } from "../../media.ts";
import type { PageData, Section } from "../../pageSchema.ts";

/** A picture already on the page that the new photo could replace. */
export type PhotoSlot = { index: number; url: string; label: string };
/** Sections with one picture of their own. */
type PicturedSection = Extract<Section, { type: "hero" | "richtext" | "values" | "testimonials" }>;
const PICTURED = ["hero", "richtext", "values", "testimonials"];
export const isPictured = (s: Section | undefined): s is PicturedSection => !!s && PICTURED.includes(s.type);

export type PhotoTarget = "gallery" | "team" | "new_gallery" | PicturedSection["type"];
export type PhotoPlacement = {
  target: PhotoTarget;
  /** Section it goes in; for "new_gallery", where the new section is inserted. */
  sectionIndex: number;
  /** Pictures the owner can choose to replace on the approval card. */
  slots: PhotoSlot[];
  /** The picture to replace; null adds the photo beside the others. */
  slot: number | null;
  photo: { url: string; alt: string };
};

const MAX_SLOTS = 12;

export function slotsOf(section: Section | undefined): PhotoSlot[] {
  if (section?.type === "gallery") {
    return (section.images ?? [])
      .map((x, index) => ({ index, url: x?.url?.trim() ?? "", label: x?.alt?.trim() || `Picture ${index + 1}` }))
      .filter((x) => x.url && !isVideoUrl(x.url))
      .slice(0, MAX_SLOTS);
  }
  if (section?.type === "team") {
    return (section.members ?? []).map((m, index) => ({ index, url: m?.photoUrl?.trim() ?? "", label: m?.name?.trim() || `Person ${index + 1}` }));
  }
  if (isPictured(section)) {
    const url = section.image?.url?.trim();
    return url ? [{ index: 0, url, label: section.type === "hero" ? "Main picture" : "Picture" }] : [];
  }
  return [];
}

/** Where a page's first gallery goes: ahead of the closing questions and contact blocks. */
export function newGalleryIndex(sections: Section[]): number {
  const at = sections.findIndex((s) => s?.type === "faq" || s?.type === "contact_card");
  return at === -1 ? sections.length : at;
}

/** The section as it is now, even if other changes moved it since the suggestion; -1 when it is gone. */
function findTarget(sections: Section[], p: PhotoPlacement, slot: number | null): number {
  const expected = slot === null ? null : (p.slots.find((s) => s.index === slot)?.url ?? null);
  const fits = (s: Section | undefined) => {
    if (!s || s.type !== p.target) return false;
    if (slot === null) return true;
    const now = s.type === "gallery" ? s.images?.[slot]?.url : s.type === "team" ? s.members?.[slot]?.photoUrl : isPictured(s) ? s.image?.url : undefined;
    return now !== undefined ? now.trim() === (expected ?? "") : s.type === "team" && !!s.members?.[slot] && !expected;
  };
  if (fits(sections[p.sectionIndex])) return p.sectionIndex;
  const hits = sections.map((s, i) => (fits(s) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0]! : -1;
}

/**
 * The page with the photo in place, or null when the picture it would replace has changed since.
 * `choice` is the owner's pick on the card: a slot number, null to add beside the others, or undefined
 * for the suggested one.
 */
export function placePhoto(page: PageData, p: PhotoPlacement, choice?: number | null): PageData | null {
  const sections = Array.isArray(page.sections) ? [...page.sections] : [];
  const photo = { url: p.photo.url, alt: p.photo.alt };

  if (p.target === "new_gallery") {
    // Another photo from the same answer may have made the gallery already.
    const at = sections.findIndex((s) => s?.type === "gallery");
    const g = sections[at];
    if (g?.type === "gallery") sections[at] = { ...g, images: [...(g.images ?? []).filter((x) => x.url?.trim()), photo] };
    else sections.splice(Math.min(p.sectionIndex, sections.length), 0, { type: "gallery", title: "", images: [photo] });
    return { ...page, sections };
  }

  const slot = choice === undefined ? p.slot : choice;
  const at = findTarget(sections, p, slot);
  const s = sections[at];
  if (s?.type === "gallery") {
    const images = s.images ?? [];
    sections[at] = {
      ...s,
      images: slot === null ? [...images.filter((x) => x.url?.trim()), photo] : images.map((x, i) => (i === slot ? { ...x, ...photo } : x)),
    };
    return { ...page, sections };
  }
  if (isPictured(s)) {
    sections[at] = { ...s, image: photo };
    return { ...page, sections };
  }
  if (s?.type === "team" && slot !== null) {
    sections[at] = { ...s, members: s.members.map((m, i) => (i === slot ? { ...m, photoUrl: photo.url } : m)) };
    return { ...page, sections };
  }
  return null;
}

// Rules of the live editor: what a tap on the page changes. The page on screen is not the stored page:
// hidden sections are left out and lists from Business (menu, projects, doctors...) are merged in, so every
// edit has to find its way back to where the content is kept. Pure; relative imports only (Node test runner).
import { mergeBusinessData, planBusinessData, toServiceItem, toTeamMember, toUseCaseItem, type MergeOptions } from "./businessData/merge.ts";
import type { SectionTarget } from "./businessData/kinds.ts";
import type { BusinessItemRow } from "./businessData/types.ts";
import type { PageData, Section, SectionImage, ServicesSection } from "./pageSchema.ts";
import { carryChanges, fillFromSite, sameData } from "./sharedContent.ts";
import { isVideoUrl } from "./media.ts";
import { photoKey } from "./photoFocus.ts";
import { hasWorkPanel } from "../templates/shared/workPanel.ts";
import { hasItemPictures, hasSectionPicture, type SectionPlace } from "../templates/shared/photos.ts";

type Rec = Record<string, unknown>;
const rec = (v: unknown) => v as Rec;

const LIST_FIELD: Partial<Record<Section["type"], string>> = {
  services: "items", values: "items", use_cases: "items", testimonials: "items", faq: "items",
  team: "members", gallery: "images", backed_by: "logos",
};
const listOf = (s: Section | undefined): Rec[] => {
  const f = s ? LIST_FIELD[s.type] : undefined;
  const list = f ? rec(s)[f] : null;
  return Array.isArray(list) ? list.map((x) => (x && typeof x === "object" ? (x as Rec) : {})) : [];
};

// ---------- pages ----------

export type LivePage = { id: string; key: string; home: boolean; data: PageData };

/** One page changed: the same change is made on every page that shows the same items. */
export function editPage<P extends LivePage>(pages: P[], id: string, next: PageData): P[] {
  const page = pages.find((p) => p.id === id);
  if (!page || sameData(page.data, next)) return pages;
  return pages.map((p) => {
    if (p.id === id) return { ...p, data: next };
    const data = carryChanges(page.data, next, p.data);
    return data === p.data ? p : { ...p, data };
  });
}

/** The page as visitors see it, and for each section shown, its place in the stored page. */
export function displayPage(page: PageData, items: BusinessItemRow[], opts: MergeOptions): { page: PageData; index: number[] } {
  const index: number[] = [];
  const sections = (page.sections ?? []).filter((s, i) => {
    const show = !!s?.type && !opts.hiddenSections?.includes(s.type as SectionTarget);
    if (show) index.push(i);
    return show;
  });
  return { page: mergeBusinessData({ ...page, sections }, items, opts), index };
}

export function addSection(pages: LivePage[], id: string, at: number, section: Section): PageData | null {
  const page = pages.find((p) => p.id === id);
  if (!page) return null;
  const sections = [...page.data.sections];
  sections.splice(at, 0, section);
  // A list added to a page starts with what the site already has.
  return fillFromSite({ ...page.data, sections }, pages.filter((p) => p.id !== id).map((p) => p.data), { home: page.home });
}

export function moveSection(page: PageData, from: number, to: number): PageData {
  const sections = [...page.sections];
  const [moved] = sections.splice(from, 1);
  if (!moved) return page;
  sections.splice(to, 0, moved);
  return { ...page, sections };
}

export function removeSection(page: PageData, at: number): PageData {
  return { ...page, sections: page.sections.filter((_, i) => i !== at) };
}

export const replaceSection = (page: PageData, at: number, next: Section): PageData => ({
  ...page,
  sections: page.sections.map((s, i) => (i === at ? next : s)),
});

// ---------- text ----------

export type ItemEdit = { item: number; patch: Rec };

/**
 * An edit made on the section as shown, brought back to the stored section. Only what changed is taken, so
 * merged-in content is never copied into the page. Edits to items kept in Business come back separately.
 */
export function storeEdit(stored: Section, shown: Section, next: Section, fromBusiness: boolean): { section: Section; items: ItemEdit[] } {
  const listField = LIST_FIELD[stored.type];
  const out: Rec = { ...rec(stored) };
  const items: ItemEdit[] = [];
  for (const [k, value] of Object.entries(next)) {
    const was = rec(shown)[k];
    if (sameData(value, was)) continue;
    if (!Array.isArray(value) || !Array.isArray(was) || k !== listField || value.length !== was.length) {
      if (!(k === listField && fromBusiness)) out[k] = value;
      continue;
    }
    const mine = Array.isArray(rec(stored)[k]) ? (rec(stored)[k] as Rec[]) : [];
    const list = [...mine];
    value.forEach((v, i) => {
      const patch = Object.fromEntries(Object.entries(v as Rec).filter(([f, x]) => !sameData(x ?? "", (was[i] as Rec)?.[f] ?? "")));
      if (!Object.keys(patch).length) return;
      if (fromBusiness) return void items.push({ item: i, patch });
      // Business photos are added to galleries, so a picture is found by its address, not its place.
      const at = stored.type === "gallery" ? mine.findIndex((m) => m?.url === (was[i] as Rec)?.url) : i;
      if (at >= 0 && at < mine.length) list[at] = { ...mine[at], ...patch };
    });
    out[k] = list;
  }
  return { section: out as unknown as Section, items };
}

const MARK = "\u0001";
const trimSeparators = (s: string) => s.replace(/^[\s·]+|[\s·]+$/g, "");

/** The owner's own words inside a line that also shows a price, a time or tags. Null when those were changed too. */
function ownWords(row: BusinessItemRow, field: "description" | "bio", compose: (r: BusinessItemRow) => string, text: string): string | null {
  const [before = "", after = ""] = compose({ ...row, data: { ...row.data, [field]: MARK } }).split(MARK);
  const head = before.replace(/[\s·]+$/, "");
  const tail = after.replace(/^[\s·]+/, "");
  const line = text.trim();
  if (!line.startsWith(head) || !line.endsWith(tail) || line.length < head.length + tail.length) return null;
  return trimSeparators(line.slice(head.length, line.length - tail.length));
}

export type RowPatch = { name?: string; data?: Rec };

/** Where a change to an item from Business belongs. Null: it has to be changed on the item itself. */
export function rowPatch(row: BusinessItemRow, type: SectionTarget, patch: Rec): RowPatch | null {
  const out: RowPatch = {};
  const data: Rec = { ...row.data };
  for (const [field, raw] of Object.entries(patch)) {
    const value = String(raw ?? "").trim();
    if (field === "title" || field === "name") {
      if (!value) return null;
      out.name = value.slice(0, 120);
    } else if (field === "role") data.specialty = value;
    else if (field === "desc" || field === "description" || field === "bio") {
      const key = field === "bio" ? "bio" : "description";
      const words = ownWords(row, key, (r) => (type === "team" ? toTeamMember(r).bio : type === "services" ? toServiceItem(r).desc : toUseCaseItem(r).description), value);
      if (words === null) return null;
      data[key] = words;
    } else return null;
  }
  for (const k of Object.keys(data)) if (data[k] === "") delete data[k];
  if (!sameData(data, row.data)) out.data = data;
  return out.name === undefined && !out.data ? null : out;
}

/** Puts a picture on an item from Business: over `old` when it is one of the item's photos, else as its main one. */
export function rowPhotoPatch(row: BusinessItemRow, url: string | null, old: string): RowPatch | null {
  const data: Rec = { ...row.data };
  if (row.kind === "project") {
    const photos = (Array.isArray(data.photos) ? data.photos : []).filter((p): p is string => typeof p === "string" && !!p);
    const at = photos.indexOf(old);
    if (at >= 0) photos.splice(at, 1, ...(url ? [url] : []));
    else if (url) photos.unshift(url);
    data.photos = photos.slice(0, 6);
  } else if (row.kind === "doctor" || row.kind === "menu_item") {
    if (url) data.photo = url;
    else delete data.photo;
  } else return null;
  return { data };
}

// ---------- pictures ----------

export type PictureTarget =
  | { kind: "logo"; label: string }
  | { kind: "section"; section: number; label: string }
  | { kind: "item"; section: number; item: number; field: "photoUrl" | "url"; label: string; video?: boolean; /** When it is not the page on screen. */ page?: string }
  | { kind: "row"; rowId: string; label: string; video?: boolean }
  /** A service kept in Business, which has no picture there: the page holds it. */
  | { kind: "service"; page: string; section: number; rowId: string; label: string; video: true }
  /** A gallery photo used here too: replaced wherever the site shows it. */
  | { kind: "gallery"; url: string; label: string };

export type PictureTap = {
  url: string;
  /** Index of the section as shown, or null outside any section (header, footer). */
  shownIndex: number | null;
  /** Which of the section's pictures it is, counting from 0. */
  nth: number;
  /** How many pictures the section shows. */
  count: number;
  /** The item whose cover was tapped, when the design marks it (data-item-photo). It may have no picture yet. */
  item?: number;
  /** The name whose tab is open, when the tap was on the home panel (data-panel-photo). */
  panel?: string;
};

/** Which stored picture a tapped one is. Null when the design drew it. */
export function pictureTarget(
  tap: PictureTap,
  ctx: { templateKey: string; place: SectionPlace; logoUrl: string | null; pages: LivePage[]; shown: PageData; index: number[]; items: BusinessItemRow[]; hidden: readonly SectionTarget[] },
): PictureTarget | null {
  const { url, shownIndex, nth, count } = tap;
  const plan = planBusinessData(ctx.items, ctx.templateKey, ctx.hidden);
  const rowWith = Object.values(plan.rows).flat().find((r) => r.data.photo === url || (Array.isArray(r.data.photos) && r.data.photos.includes(url)));
  const inGallery = ctx.pages.some((p) => p.data.sections.some((s) => s?.type === "gallery" && listOf(s).some((i) => i.url === url)));
  const elsewhere = (): PictureTarget | null =>
    inGallery ? { kind: "gallery", url, label: "Photo from your gallery" }
    : rowWith ? { kind: "row", rowId: rowWith.id, label: `Photo of ${rowWith.name}` }
    : url && url === ctx.logoUrl ? { kind: "logo", label: "Logo" } : null;

  const s = shownIndex === null ? undefined : ctx.shown.sections[shownIndex];
  const section = shownIndex === null ? undefined : ctx.index[shownIndex];
  if (!s || section === undefined) return elsewhere();

  const own = (s as { image?: SectionImage }).image?.url?.trim();
  // A home banner without a picture of its own opens with the first gallery photo on the page, else on the site.
  const lead = [ctx.shown, ...ctx.pages.map((p) => p.data)].flatMap((p) => p.sections).filter((x) => x?.type === "gallery").flatMap(listOf).find((i) => i.url && !isVideoUrl(String(i.url)))?.url;
  if (tap.panel !== undefined) return panelTarget(tap.panel, url, plan, ctx);
  if (own && own === url && tap.item === undefined) return { kind: "section", section, label: s.type === "hero" ? "Main picture" : "Picture" };

  const list = listOf(s);
  const field = s.type === "gallery" || s.type === "backed_by" ? "url" : "photoUrl";
  const rows = plan.rows[s.type as SectionTarget];
  const onItem = (item: number): PictureTarget | null => {
    if (item < 0 || item >= list.length) return null;
    const name = String(list[item]!.title ?? list[item]!.name ?? list[item]!.alt ?? "").trim();
    const label = name ? `Picture for ${name}` : "Picture";
    const video = hasWorkPanel(ctx.templateKey) && s.type === "use_cases" ? { video: true } : {};
    if (rows) return rows[item] && rowPhotoPatch(rows[item]!, "x", "") ? { kind: "row", rowId: rows[item]!.id, label, ...video } : null;
    if (s.type !== "gallery") return { kind: "item", section, item, field, label, ...video };
    // The gallery on screen can end with photos from Business; those are not in the stored list.
    const stored = listOf(ctx.pages.find((p) => p.data.sections[section]?.type === "gallery" && listOf(p.data.sections[section]).some((i) => i.url === url))?.data.sections[section]);
    const at = stored.findIndex((i) => i.url === url);
    return at < 0 ? null : { kind: "gallery", url, label };
  };

  if (tap.item !== undefined) return onItem(tap.item);
  const match = list.findIndex((i) => i[field] === url);
  if (match >= 0) return onItem(match) ?? elsewhere();
  if (url && url === ctx.logoUrl) return { kind: "logo", label: "Logo" };

  if (hasSectionPicture(ctx.templateKey, s.type, ctx.place)) {
    // Home banners can show several photos: the first is the banner's own, the rest come from the gallery.
    if (s.type !== "hero" || (!own && (ctx.place.page !== "home" || url === lead || !inGallery))) {
      return { kind: "section", section, label: s.type === "hero" ? "Main picture" : "Picture" };
    }
    return elsewhere();
  }
  if (hasItemPictures(ctx.templateKey, s.type) && list.length && (count === list.length || nth === 0)) return onItem(nth) ?? elsewhere();
  return elsewhere();
}

/** Where the picture of a name on the home panel is kept: on that service or project, wherever the site lists it. */
function panelTarget(name: string, url: string, plan: ReturnType<typeof planBusinessData>, ctx: { pages: LivePage[]; hidden: readonly SectionTarget[] }): PictureTarget | null {
  const label = `Picture or video for ${name}`;
  const core = ["home", "about", "contact"].flatMap((key) => ctx.pages.find((p) => p.key === key) ?? []);
  let first: PictureTarget | null = null;
  for (const page of core) {
    for (const [section, s] of page.data.sections.entries()) {
      if ((s?.type !== "services" && s?.type !== "use_cases") || ctx.hidden.includes(s.type)) continue;
      const rows = plan.rows[s.type];
      const item = rows ? rows.findIndex((r) => r.name.trim() === name) : listOf(s).findIndex((i) => String(i.title ?? "").trim() === name);
      if (item < 0) continue;
      const row = rows?.[item];
      const target: PictureTarget = !row ? { kind: "item", page: page.id, section, item, field: "photoUrl", label, video: true }
        : s.type === "services" ? { kind: "service", page: page.id, section, rowId: row.id, label, video: true }
        : { kind: "row", rowId: row.id, label, video: true };
      const has = !row ? listOf(s)[item]!.photoUrl : s.type === "services" ? s.itemPhotos?.[row.id]?.photoUrl : toUseCaseItem(row).photoUrl;
      if (has && has === url) return target;
      first ??= target;
    }
  }
  return first;
}

/** Every page with a gallery photo swapped (or taken out when `url` is null). */
export function replaceGalleryPhoto<P extends LivePage>(pages: P[], old: string, url: string | null, alt = ""): P[] {
  const same = (u: string | undefined) => !!u && photoKey(u) === photoKey(old);
  return pages.map((p) => {
    let touched = false;
    const sections = p.data.sections.map((s) => {
      if (s?.type !== "gallery" || !s.images?.some((i) => same(i?.url))) return s;
      touched = true;
      const images = url ? s.images.map((i) => (same(i?.url) ? { ...i, url, alt: alt || i.alt } : i)) : s.images.filter((i) => !same(i?.url));
      return { ...s, images };
    });
    return touched ? { ...p, data: { ...p.data, sections } } : p;
  });
}

/** Sets or clears a picture kept on a page. */
export function setPagePicture(page: PageData, target: Extract<PictureTarget, { kind: "section" | "item" | "service" }>, url: string | null, alt = ""): PageData {
  const s = page.sections[target.section];
  if (!s) return page;
  if (target.kind === "section") {
    const next = { ...s } as Section & { image?: SectionImage };
    if (url) next.image = { url, alt };
    else delete next.image;
    return replaceSection(page, target.section, next);
  }
  if (target.kind === "service") {
    const { [target.rowId]: _old, ...itemPhotos } = (s as ServicesSection).itemPhotos ?? {};
    if (url) itemPhotos[target.rowId] = { photoUrl: url };
    return replaceSection(page, target.section, { ...(s as ServicesSection), itemPhotos });
  }
  const field = LIST_FIELD[s.type];
  if (!field) return page;
  const list = listOf(s).map((i, n) => {
    if (n !== target.item) return i;
    const next = { ...i };
    if (url) next[target.field] = url;
    else if (s.type === "backed_by") next[target.field] = null;
    else delete next[target.field];
    return next;
  });
  return replaceSection(page, target.section, { ...rec(s), [field]: list } as unknown as Section);
}


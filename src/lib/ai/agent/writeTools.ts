// Write tools of the "Ask AI" assistant. Each entry is one kind of change the owner can approve: its
// schema (shown to tool-calling models), its line in the JSON shape (shown to free-tier models) and its
// validator, which turns the model's arguments into a safe AssistantAction proposal or rejects them.
// Both the native tool-calling path and the JSON-in-text path go through ProposalCollector, so they
// produce identical proposals. Nothing here writes: the owner applies proposals from the panel
// (assistantApply.ts holds the applier and undo for each type; its maps are typed to cover them all).
// Pure; relative imports only (Node test runner).
import { defaultSection, type PageData, type Section } from "../../pageSchema.ts";
import { slugify } from "../../slugify.ts";
import { buildPresetPageData, uniquePageKey } from "../../../templates/pagePresets.ts";
import { hasSectionPicture, sectionPlace } from "../../../templates/shared/photos.ts";
import { isPictured, newGalleryIndex, slotsOf } from "./photoPlacement.ts";
import { plainReply, plainWords } from "../plainWords.ts";
import { BUDGETS } from "../prompts/rules.ts";
import { cleanCopyField, fitSentence, type CopyFacts } from "../quality.ts";
import {
  MAX_ACTIONS,
  MAX_BLOG_POSTS,
  MAX_REPLY_CHARS,
  SECTION_LABEL_FOR,
  assistantFacts,
  clip,
  findPage,
  isRecord,
  isSectionType,
  layoutOptions,
  listBehind,
  pageRef,
  polishSection,
  profileFieldLabel,
  sameJson,
  shapeBlogPost,
  shapeEditedSection,
  shapeNewSection,
  shapePostUpdate,
  shapeProfileUpdate,
  type AssistantAction,
  type AssistantResult,
  type PostRef,
  type SiteSnapshot,
} from "../siteAssistant.ts";
import { MAX_NEW_ITEMS, matchExisting, shapeItemRemoval, shapeItemUpdate, shapeNewItems } from "../listItems.ts";
import { describeSettings, shapeSettings } from "../shopSettings.ts";
import { shapeColors } from "../siteColors.ts";
import { describePriceAdjust, shapeExactPrices, shapePriceAdjust } from "../priceAdjust.ts";
import { MAX_PRODUCT_ACTIONS, describeProduct, ownerNumbers, shapeNewProduct, shapeProductUpdate, shapeStockUpdate } from "../shopAssistant.ts";
import type { Attachment, JsonSchema, ToolSpec } from "./types.ts";

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
/** A proposal before the collector numbers it. */
export type ActionDraft = DistributiveOmit<AssistantAction, "id">;
export type ActionType = AssistantAction["type"];

/** Everything a validator may consult. Only `ownerText` (the owner's own messages) can vouch for new facts. */
export type ProposalState = {
  snapshot: SiteSnapshot;
  ownerText: string;
  /** The owner's words plus the text read from a price list they attached: both may vouch for a price of an item or product. */
  said: string;
  /** Files the owner attached, already in the site's storage. The only photos a proposal can use. */
  attachments: Attachment[];
  /** Pictures already spoken for in this answer, so two photos never replace the same one. */
  takenPhotoSlots: Set<string>;
  facts: CopyFacts;
  takenKeys: string[];
  editedSections: Set<string>;
  takenSlugs: string[];
  takenNames: string[];
  touchedProducts: Set<string>;
  /** Stored prices already covered by an adjust_prices in this answer, so none is changed twice. */
  repriced: Set<string>;
  takenPostSlugs: string[];
  takenPostTitles: string[];
  postCount: number;
  hasProfileUpdate: boolean;
  /** One-off changes already in this answer: "colors", "logo", "settings", "page:menu", "post:my-post", "item:<id>", "photos:<id>". */
  done: Set<string>;
  /** Items added to a list in this answer. */
  takenItems: Set<string>;
};

export type WriteTool = {
  name: ActionType;
  /** Shop changes have their own, larger cap. */
  group: "site" | "shop";
  description: string;
  /** This tool's arguments as one line of the JSON-in-text shape. */
  jsonShape: string;
  parameters: JsonSchema;
  /** The validated proposal, or null when it is invalid, unsafe or changes nothing. A string says why not, in words fit for the owner. */
  propose: (args: Record<string, unknown>, st: ProposalState, summary: string) => ActionDraft | string | null;
};

const str = (description: string): JsonSchema => ({ type: "string", description });
const num = (description: string): JsonSchema => ({ type: "number", description });
const bool = (description: string): JsonSchema => ({ type: "boolean", description });
const obj = (description: string): JsonSchema => ({ type: "object", description, additionalProperties: true });
const SUMMARY = str("A short plain-words label for the owner, e.g. \"Stronger homepage headline\".");
const PAGE = str("Page key, as shown in PAGE \"key\".");
const SECTION = { type: "integer", description: "The [number] shown before the section." } as const satisfies JsonSchema;

function params(properties: Record<string, JsonSchema>, required: string[]): JsonSchema {
  return { type: "object", properties: { ...properties, summary: SUMMARY }, required, additionalProperties: false };
}

const editSection: WriteTool = {
  name: "edit_section",
  group: "site",
  description: "Rewrite the text of one existing section. Images, links and the section type stay as they are.",
  jsonShape: '{ "type": "edit_section", "page": page key, "section": section number, "content": full section JSON with your new text, "summary": string }',
  parameters: params({ page: PAGE, section: SECTION, content: obj("The whole section with the same type and your new text.") }, ["page", "section", "content"]),
  propose(a, st, summary) {
    const page = findPage(st.snapshot, a.page);
    const index = Number(a.section);
    const before = page?.data.sections?.[index];
    if (!page || !Number.isInteger(index) || !before) return null;
    const slot = `${page.key}:${index}`;
    if (st.editedSections.has(slot)) return null;
    if (isRecord(a.content) && a.content.type !== undefined && a.content.type !== before.type) return null;
    let after = polishSection(shapeEditedSection(before, a.content), before, st.facts);
    // Visitors see the owner's list here, not the page's own items, so an edit to those would change nothing.
    const list = listBehind(st.snapshot, before.type);
    if (list) {
      const own = before.type === "team" ? { members: before.members } : { items: (before as { items: unknown }).items };
      after = { ...after, ...own } as Section;
      if (sameJson(before, after)) return `What visitors see there comes from your ${list} list. Tell me which one to change and I'll change it in the list.`;
    }
    if (sameJson(before, after)) return null;
    st.editedSections.add(slot);
    return { type: "edit_section", ...pageRef(st.snapshot, page), sectionIndex: index, before, after, summary: summary || `Update the ${SECTION_LABEL_FOR[before.type]} section` };
  },
};

const addSection: WriteTool = {
  name: "add_section",
  group: "site",
  description: "Add a new section to a page.",
  jsonShape: '{ "type": "add_section", "page": page key, "position": section number to insert before (or -1 for the end), "content": full section JSON, "summary": string }',
  parameters: params(
    { page: PAGE, position: { type: "integer", description: "Section number to insert before, or -1 for the end." }, content: obj("The full section JSON, including its type.") },
    ["page", "content"],
  ),
  propose(a, st, summary) {
    const page = findPage(st.snapshot, a.page);
    const content = isRecord(a.content) ? a.content : null;
    if (!page || !content || !isSectionType(content.type)) return null;
    const section = polishSection(shapeNewSection(content.type, content), null, st.facts);
    // The events and booking blocks fill themselves, so an empty one is complete.
    if (content.type !== "events" && content.type !== "booking" && sameJson(section, defaultSection(content.type))) return null;
    const len = page.data.sections?.length ?? 0;
    const pos = Number(a.position);
    const position = Number.isInteger(pos) && pos >= 0 && pos <= len ? pos : len;
    return { type: "add_section", ...pageRef(st.snapshot, page), position, section, summary: summary || `Add a ${SECTION_LABEL_FOR[content.type]} section` };
  },
};

function removeOrMove(kind: "remove_section" | "move_section"): WriteTool["propose"] {
  return (a, st, summary) => {
    const page = findPage(st.snapshot, a.page);
    const index = Number(a.section);
    const before = page?.data.sections?.[index];
    if (!page || !Number.isInteger(index) || !before) return null;
    const slot = `${page.key}:${index}`;
    if (st.editedSections.has(slot)) return null;
    const label = SECTION_LABEL_FOR[before.type];
    if (kind === "remove_section") {
      st.editedSections.add(slot);
      return { type: "remove_section", ...pageRef(st.snapshot, page), sectionIndex: index, before, summary: summary || `Remove the ${label} section` };
    }
    const last = page.data.sections.length - 1;
    const to = Math.min(Math.max(Number(a.to), 0), last);
    if (!Number.isInteger(to) || to === index) return null;
    st.editedSections.add(slot);
    return { type: "move_section", ...pageRef(st.snapshot, page), sectionIndex: index, to, before, summary: summary || `Move the ${label} section` };
  };
}

const removeSection: WriteTool = {
  name: "remove_section",
  group: "site",
  description: "Remove (hide) a section from a page. Only when the owner asks to remove, hide or delete it.",
  jsonShape: '{ "type": "remove_section", "page": page key, "section": section number, "summary": string }',
  parameters: params({ page: PAGE, section: SECTION }, ["page", "section"]),
  propose: removeOrMove("remove_section"),
};

const moveSection: WriteTool = {
  name: "move_section",
  group: "site",
  description: "Move a section to a new position on its page.",
  jsonShape: '{ "type": "move_section", "page": page key, "section": section number, "to": new section number, "summary": string }',
  parameters: params({ page: PAGE, section: SECTION, to: { type: "integer", description: "New section number." } }, ["page", "section", "to"]),
  propose: removeOrMove("move_section"),
};

const setPhoto: WriteTool = {
  name: "set_photo",
  group: "site",
  description:
    "Put a photo the owner attached on a page: replace the page's main picture (the default), replace another picture, add it beside the others, set a team member's photo, or put it in a text section such as 'Our story'. Works even when the photo has no description.",
  jsonShape:
    '{ "type": "set_photo", "page": page key, "photo": attachment number, "section": number of the gallery, team or text section it goes in (optional), "replace": which picture or person in it, counting from 1 (optional), "add": true to add it beside the pictures already there, "alt": what the photo shows, or "", "summary": string }',
  parameters: params(
    {
      page: PAGE,
      photo: { type: "integer", description: "Number of the owner's attached file." },
      section: { type: "integer", description: "The [number] of the gallery, team or text section it goes in. Leave out for the page's main picture." },
      replace: { type: "integer", description: "Which picture or team member in that section, counting from 1. Leave out for the first picture." },
      add: bool("True to add the photo beside the others instead of replacing one."),
      alt: str("A few words on what the photo shows, only when you know; otherwise \"\"."),
    },
    ["page", "photo"],
  ),
  propose(a, st, summary) {
    const page = findPage(st.snapshot, a.page);
    const file = st.attachments[(a.photo === undefined && st.attachments.length === 1 ? 1 : Number(a.photo)) - 1];
    if (!page || !file) return null;
    const sections = page.data.sections ?? [];
    const photo = { url: file.url, alt: cleanCopyField(clip(a.alt, 120), "alt", st.facts) || st.snapshot.businessName };
    const base = { type: "set_photo" as const, ...pageRef(st.snapshot, page), photo };
    const wanted = a.replace === undefined || a.replace === null ? null : Number(a.replace) - 1;

    const given = a.section === undefined || a.section === null ? -1 : Number(a.section);
    if (sections[given]?.type === "team") {
      const slots = slotsOf(sections[given]);
      const slot = wanted ?? (slots.length === 1 ? 0 : -1);
      if (!slots[slot] || st.takenPhotoSlots.has(`${page.key}:${given}:${slot}`)) return null;
      st.takenPhotoSlots.add(`${page.key}:${given}:${slot}`);
      st.editedSections.add(`${page.key}:${given}`);
      return { ...base, target: "team", sectionIndex: given, slots, slot, summary: summary || `New photo for ${slots[slot].label}` };
    }

    const asked = sections[given];
    if (isPictured(asked) && asked.type !== "hero" && hasSectionPicture(st.snapshot.templateKey, asked.type, sectionPlace(page.key, page.kind === "extra", given))) {
      if (st.takenPhotoSlots.has(`${page.key}:${given}:0`)) return null;
      st.takenPhotoSlots.add(`${page.key}:${given}:0`);
      st.editedSections.add(`${page.key}:${given}`);
      const slots = slotsOf(asked);
      return { ...base, target: asked.type, sectionIndex: given, slots, slot: slots.length ? 0 : null, summary: summary || "Put your photo in this section" };
    }
    // The design has no picture in the section they asked for. The card must say where the photo goes instead.
    if (asked && asked.type !== "gallery" && asked.type !== "hero") summary = "";
    const elsewhere = asked && asked.type !== "gallery" && asked.type !== "hero" ? " (this design shows no picture in the section you asked for)" : "";

    const hero = sections.findIndex((s) => s?.type === "hero" && slotsOf(s).length > 0);
    if (hero >= 0 && a.add !== true && sections[given]?.type !== "gallery" && !st.takenPhotoSlots.has(`${page.key}:${hero}:0`)) {
      st.takenPhotoSlots.add(`${page.key}:${hero}:0`);
      st.editedSections.add(`${page.key}:${hero}`);
      return { ...base, target: "hero", sectionIndex: hero, slots: slotsOf(sections[hero]), slot: 0, summary: summary || `Replace the main picture with your photo${elsewhere}` };
    }

    // A banner with no picture of its own shows the page's first gallery photo.
    const at = sections[given]?.type === "gallery" ? given : sections.findIndex((s) => s?.type === "gallery");
    if (at < 0) {
      return { ...base, target: "new_gallery", sectionIndex: newGalleryIndex(sections), slots: [], slot: null, summary: summary || `Add your photo to a gallery${elsewhere}` };
    }
    const slots = slotsOf(sections[at]);
    const free = slots.filter((s) => !st.takenPhotoSlots.has(`${page.key}:${at}:${s.index}`));
    if (a.add !== true && wanted !== null && !slots.some((s) => s.index === wanted)) return null;
    const slot = a.add === true ? null : ((wanted === null ? free[0] : free.find((s) => s.index === wanted))?.index ?? null);
    if (slot !== null) st.takenPhotoSlots.add(`${page.key}:${at}:${slot}`);
    // A text edit of this section carries its old pictures, so it must not follow a photo change.
    st.editedSections.add(`${page.key}:${at}`);
    return { ...base, target: "gallery", sectionIndex: at, slots, slot, summary: summary || `${slot === null ? "Add your photo to the gallery" : "Replace a gallery picture with your photo"}${elsewhere}` };
  },
};

const setSeo: WriteTool = {
  name: "set_seo",
  group: "site",
  description: "Set a page's Google title and description.",
  jsonShape: '{ "type": "set_seo", "page": page key, "title": string, "description": string, "summary": string }',
  parameters: params({ page: PAGE, title: str(`At most ${BUDGETS.seoTitle} characters.`), description: str(`At most ${BUDGETS.seoDescription} characters.`) }, ["page"]),
  propose(a, st, summary) {
    const page = findPage(st.snapshot, a.page);
    if (!page) return null;
    const before = { title: page.data.seo?.title ?? "", description: page.data.seo?.description ?? "" };
    const title = fitSentence(cleanCopyField(clip(a.title, 200), "title", st.facts), BUDGETS.seoTitle);
    const description = fitSentence(cleanCopyField(clip(a.description, 400), "description", st.facts), BUDGETS.seoDescription);
    const after = { title: title || before.title, description: description || before.description };
    if (sameJson(before, after)) return null;
    return { type: "set_seo", ...pageRef(st.snapshot, page), before, after, summary: `How your ${page.key} page shows up on Google` };
  },
};

const updateProfile: WriteTool = {
  name: "update_profile",
  group: "site",
  description: "Change business details shown across the site: name, tagline, description, address, phone, WhatsApp, email, social links, opening hours.",
  jsonShape: '{ "type": "update_profile", "fields": { only the business details to change, e.g. "phone": string, "hours": string }, "summary": string }',
  parameters: params(
    {
      fields: {
        type: "object",
        description: "Only the details to change. Use \"\" to clear one.",
        properties: {
          business_name: str("Business name"), tagline: str("Tagline"), description: str("About the business"), address: str("Address"),
          phone: str("Phone, exactly as the owner typed it"), whatsapp: str("WhatsApp number, exactly as typed"), email: str("Email, exactly as typed"),
          instagram: str("Instagram handle or link"), facebook: str("Facebook link"), twitter: str("X / Twitter handle"), tiktok: str("TikTok handle"),
          hours: str("Opening hours, one line per row"),
        },
        additionalProperties: false,
      },
    },
    ["fields"],
  ),
  propose(a, st, summary) {
    if (st.hasProfileUpdate) return null;
    const fields = isRecord(a.fields) ? a.fields : a;
    const change = shapeProfileUpdate(fields, st.snapshot.profile, st.ownerText, st.facts);
    if (!change) return null;
    st.hasProfileUpdate = true;
    const names = Object.keys(change.after).map((f) => profileFieldLabel(f).toLowerCase());
    return { type: "update_profile", ...change, summary: summary || `Update ${names.join(", ")}` };
  },
};

const addPage: WriteTool = {
  name: "add_page",
  group: "site",
  description: "Create a new page (saved as a hidden draft). Only when the owner asks for a new page.",
  jsonShape: '{ "type": "add_page", "name": string, "layout": layout key, "sections": [full section JSON, ...], "summary": string }',
  parameters: params(
    {
      name: str("Page name for the menu, e.g. \"Catering\"."),
      layout: str("A layout key from the list in the instructions."),
      sections: { type: "array", description: "The layout's sections filled with real copy; hero first, contact_card last.", items: obj("A section JSON") },
    },
    ["name"],
  ),
  propose(a, st, summary) {
    const label = clip(a.name, 40);
    const base = slugify(label);
    if (!label || !base) return null;
    const key = uniquePageKey(base, st.takenKeys);
    const layouts = layoutOptions(st.snapshot.templateKey);
    const layout = layouts.find((l) => l.key === a.layout) ?? layouts.find((l) => l.key === "page")!;
    const fromModel = Array.isArray(a.sections)
      ? a.sections
          .filter((s): s is Record<string, unknown> => isRecord(s) && isSectionType(s.type))
          .slice(0, 10)
          .map((s) => polishSection(shapeNewSection(s.type as Section["type"], s), null, st.facts))
      : [];
    const data: PageData =
      fromModel.length > 0 ? { seo: { title: label, description: "" }, sections: fromModel } : buildPresetPageData({ ...layout, label, headline: label });
    st.takenKeys.push(key);
    return { type: "add_page", key, label, data, summary: summary || `Add a "${label}" page` };
  },
};

const addBlogPost: WriteTool = {
  name: "add_blog_post",
  group: "site",
  description: "Write a new blog post (draft unless the owner asked to publish it now).",
  jsonShape:
    '{ "type": "add_blog_post", "title": string, "excerpt": string, "body": article html string, "tags": [string], "seoTitle": string, "seoDescription": string, "publish": boolean, "summary": string }',
  parameters: params(
    {
      title: str("Post title"),
      excerpt: str("One sentence, at most 200 characters."),
      body: str("Article HTML using only p, h2, h3, ul, ol, li, strong, em, blockquote, a."),
      tags: { type: "array", items: { type: "string" }, description: "1 to 3 short topics." },
      seoTitle: str("Google title"),
      seoDescription: str("Google description"),
      publish: bool("True only when the owner asked for it to go live now."),
    },
    ["title", "body"],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.blog || st.postCount >= MAX_BLOG_POSTS) return null;
    const post = shapeBlogPost(a, st.facts, st.takenPostSlugs);
    if (!post || st.takenPostTitles.includes(post.title.toLowerCase())) return null;
    st.takenPostSlugs.push(post.slug);
    st.takenPostTitles.push(post.title.toLowerCase());
    st.postCount++;
    return { type: "add_blog_post", post, summary: summary || `Blog post: “${post.title}”` };
  },
};

const addProduct: WriteTool = {
  name: "add_product",
  group: "shop",
  description: "Add a product to the shop. The price must be one the owner typed.",
  jsonShape:
    '{ "type": "add_product", "name": string, "price": number in naira, "compareAtPrice": number|null, "description": string, "category": string, "stock": number (when one count covers the product or every option), "variants": [{ "options": { "Size": "M", "Colour": "Red" }, "stock": number, "price": number }], "featured": boolean, "imageQuery": string, "photo": number, "summary": string }',
  parameters: params(
    {
      name: str("Product name"),
      price: num("Price in naira, exactly as the owner stated it."),
      compareAtPrice: { type: ["number", "null"], description: "Old price in naira, if the owner gave one." },
      description: str("1 to 3 sentences built only from what the owner said."),
      category: str("An existing category name, or a short new one."),
      stock: num("Stock count, when one number covers the product or every one of its options."),
      variants: {
        type: "array",
        description: "Every colour, size or other option the owner mentioned, one entry each. Leave out when they mentioned none.",
        items: {
          type: "object",
          properties: { options: obj("e.g. {\"Size\": \"M\"}"), stock: num("Stock for this option. One number given for several options goes on each of them."), price: num("Price in naira if different") },
          additionalProperties: false,
        },
      },
      featured: bool("Show it first in the shop."),
      imageQuery: str("2 to 4 words to search a stock photo, e.g. \"red leather handbag\"."),
      photo: { type: "integer", description: "Number of the owner's attached photo to use, if any." },
    },
    ["name", "price"],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.shop) return null;
    const made = shapeNewProduct(a, st.snapshot.shop, st.said, st.facts, st.takenSlugs, st.takenNames);
    if (!made) return null;
    st.takenSlugs.push(made.product.slug);
    st.takenNames.push(made.product.name.toLowerCase());
    return { type: "add_product", product: made.product, categoryIsNew: made.categoryIsNew, imageOptions: [], summary: summary || describeProduct(made.product) };
  },
};

const updateProduct: WriteTool = {
  name: "update_product",
  group: "shop",
  description: "Change an existing product (name, description, price, category, visibility, featured). Hide with active:false instead of deleting.",
  jsonShape:
    '{ "type": "update_product", "productId": id from the SHOP block, "newName": string, "description": string, "price": number, "compareAtPrice": number|null, "category": string, "active": boolean, "featured": boolean, "summary": string }',
  parameters: params(
    {
      productId: str("Id exactly as shown in the SHOP block."),
      newName: str("New name"),
      description: str("New description"),
      price: num("New price in naira, as the owner stated it."),
      compareAtPrice: { type: ["number", "null"], description: "Old price in naira." },
      category: str("Category name"),
      active: bool("False hides it from the shop."),
      featured: bool("Show it first in the shop."),
    },
    ["productId"],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.shop) return null;
    const change = shapeProductUpdate(a, st.snapshot.shop, st.said, st.facts);
    if (!change || st.touchedProducts.has(`u:${change.product.id}`)) return null;
    st.touchedProducts.add(`u:${change.product.id}`);
    return {
      type: "update_product", productId: change.product.id, productName: change.product.name,
      before: change.before, after: change.after, categoryIsNew: change.categoryIsNew,
      summary: summary || `Update “${change.product.name}”`,
    };
  },
};

const setStock: WriteTool = {
  name: "set_stock",
  group: "shop",
  description: "Set stock counts for an existing product. Use only numbers the owner gave (0 = sold out).",
  jsonShape:
    '{ "type": "set_stock", "productId": id from the SHOP block, "changes": [{ "variantId": id from the SHOP block, or null when the product has no options or the one count is for every option, "stock": number }], "summary": string }',
  parameters: params(
    {
      productId: str("Id exactly as shown in the SHOP block."),
      changes: {
        type: "array",
        items: {
          type: "object",
          properties: { variantId: { type: ["string", "null"], description: "Option id from the SHOP block, or null when the product has no options or the one count is for every option." }, stock: num("New stock count") },
          additionalProperties: false,
        },
      },
    },
    ["productId", "changes"],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.shop) return null;
    const change = shapeStockUpdate(a, st.snapshot.shop, st.ownerText);
    if (!change || st.touchedProducts.has(`s:${change.product.id}`)) return null;
    st.touchedProducts.add(`s:${change.product.id}`);
    return { type: "set_stock", productId: change.product.id, productName: change.product.name, changes: change.changes, summary: summary || `Update stock for “${change.product.name}”` };
  },
};

const ids = (description: string): JsonSchema => ({ type: "array", items: { type: "string" }, description });

const adjustPrices: WriteTool = {
  name: "adjust_prices",
  group: "shop",
  description:
    "Raise or lower many prices at once, in the shop and on the owner's lists (menu, services, packages…), by a percentage or a fixed naira amount the owner stated. You say how much and which ones; the new prices are worked out for you, options included. Or give the exact new price of several things at once, from what the owner typed or their new price list.",
  jsonShape:
    '{ "type": "adjust_prices", "direction": "up"|"down", "percent": number, or "amount": naira to add or take off, "all": true for every price in the shop and on the lists, else false, "lists": [list kinds from LISTS, or "shop" for every product], "categories": [category names from SHOP], "productIds": [PRODUCT or ITEM ids], "exceptCategories": [names], "exceptProductIds": [ids], "roundTo": 50 or 100, only when the owner asks for rounding } or, for exact new prices, { "type": "adjust_prices", "prices": [{ "id": PRODUCT or ITEM id, "price": naira }] }',
  parameters: params(
    {
      direction: { type: "string", enum: ["up", "down"], description: "up to raise prices, down to lower them." },
      percent: num("The percentage the owner stated, e.g. 20 for 20%. Leave out for a fixed amount."),
      amount: num("The naira the owner wants added or taken off each price, e.g. 500. Leave out for a percentage."),
      all: bool("True only when the owner means every price they have. Otherwise false, with lists, categories or productIds."),
      lists: ids("Whole lists, by the kind shown in LISTS (e.g. menu_item), or \"shop\" for every product in the shop."),
      categories: ids("Shop category names exactly as listed in SHOP."),
      productIds: ids("Ids exactly as shown for a PRODUCT in SHOP or an ITEM in LISTS."),
      exceptCategories: ids("Categories the owner wants left alone."),
      exceptProductIds: ids("PRODUCT or ITEM ids the owner wants left alone."),
      roundTo: num("Round new prices to the nearest this many naira (5, 10, 50, 100, 500 or 1000). Only when the owner asks."),
      prices: {
        type: "array",
        description: "Exact new prices instead of a percentage or amount; leave everything else out then.",
        items: { type: "object", properties: { id: str("PRODUCT or ITEM id"), price: num("New price in naira") }, required: ["id", "price"], additionalProperties: false },
      },
    },
    [],
  ),
  propose(a, st) {
    const { shop, lists, templateKey } = st.snapshot;
    if (!shop && !lists) return null;
    const change = Array.isArray(a.prices) && a.prices.length ? shapeExactPrices(a.prices, shop, lists, templateKey, st.said) : shapePriceAdjust(a, shop, st.ownerText, lists, templateKey);
    if (typeof change === "string") return change;
    if (change.lines.some((l) => st.repriced.has(l.id))) return "Some of those prices are already being changed in this answer.";
    for (const l of change.lines) st.repriced.add(l.id);
    return { type: "adjust_prices", ...change, summary: describePriceAdjust(change) };
  },
};

/** The owner's Nth attached file. */
const fileAt = (st: ProposalState, n: unknown) => st.attachments[Number(n) - 1] ?? null;
const PHOTO_ARG: JsonSchema = { type: "integer", description: "Number of the owner's attached photo to use, if any." };

/** Once per answer: false when this was already proposed. */
function claim(st: ProposalState, key: string): boolean {
  if (st.done.has(key)) return false;
  st.done.add(key);
  return true;
}

const addProductPhotos: WriteTool = {
  name: "add_product_photos",
  group: "shop",
  description: "Add photos the owner attached to a product that is already in the shop.",
  jsonShape: '{ "type": "add_product_photos", "productId": id from the SHOP block, "photos": [attachment numbers], "first": true to make it the main photo, "summary": string }',
  parameters: params(
    {
      productId: str("Id exactly as shown in the SHOP block."),
      photos: { type: "array", items: { type: "integer" }, description: "Numbers of the attached files. Leave out to use them all." },
      first: bool("True when the owner wants it as the main photo, shown first."),
    },
    ["productId"],
  ),
  propose(a, st) {
    const product = st.snapshot.shop?.products.find((p) => p.id === a.productId);
    if (!product) return st.snapshot.shop ? "I couldn't find that product in your shop. Which one are the photos for?" : null;
    const wanted = Array.isArray(a.photos) && a.photos.length ? a.photos.map((n) => fileAt(st, n)) : st.attachments;
    const files = [...new Set(wanted.filter((f): f is Attachment => f !== null))];
    if (!files.length) return `Send me the photo here and I'll add it to “${product.name}”.`;
    if (product.imageCount + files.length > 10) return `“${product.name}” can have 10 photos and has ${product.imageCount}. Remove some on your products page first.`;
    if (!claim(st, `photos:${product.id}`)) return null;
    const what = files.length === 1 ? "your photo" : `${files.length} photos`;
    return {
      type: "add_product_photos", productId: product.id, productName: product.name,
      photos: files.map((f) => ({ url: f.url, alt: product.name })), first: a.first === true,
      summary: `Add ${what} to “${product.name}”`,
    };
  },
};

const ITEM_FIELDS: JsonSchema = obj("The list's other fields by name, exactly as LISTS names them, e.g. {\"category\": \"Soups\", \"description\": \"…\"}.");

/** What the list checks need from the collector. */
const shared = (st: ProposalState) => ({
  lists: st.snapshot.lists!, templateKey: st.snapshot.templateKey, said: st.said, facts: st.facts, taken: st.takenItems,
  photoUrl: (n: unknown) => (n === undefined || n === null ? null : (fileAt(st, n)?.url ?? null)),
});

const addItems: WriteTool = {
  name: "add_items",
  group: "shop",
  description: "Add one or many items to one of the owner's lists (menu, services, timetable, doctors, programmes, packages, projects). They show on the website at once. Prices must be ones the owner typed or that are in the file they attached.",
  jsonShape:
    `{ "type": "add_items", "kind": list kind from LISTS, "items": [{ "name": string, "price": naira or null, "fields": { the list's other fields }, "photo": attachment number }] (up to ${MAX_NEW_ITEMS}), "keepCurrent": false only when these replace what the page shows now, "summary": string }`,
  parameters: params(
    {
      kind: str("The list's kind, exactly as shown in LISTS."),
      items: {
        type: "array",
        description: `Up to ${MAX_NEW_ITEMS} items, all in this one call.`,
        items: {
          type: "object",
          properties: { name: str("Name"), price: { type: ["number", "null"], description: "Price in naira as the owner gave it; null when there is none." }, fields: ITEM_FIELDS, photo: PHOTO_ARG },
          required: ["name"],
          additionalProperties: false,
        },
      },
      keepCurrent: bool("False only when the owner gave a full new list that replaces what the page shows now."),
    },
    ["kind", "items"],
  ),
  propose(a, st) {
    if (!st.snapshot.lists) return null;
    const made = shapeNewItems(a, shared(st), st.snapshot.pages.map((p) => p.data));
    if (typeof made === "string") return made;
    const names = made.items.length === 1 ? `“${made.items[0]!.name}”` : `${made.items.length} items`;
    return { type: "add_items", ...made, summary: `Add ${names} to your ${made.listLabel} list` };
  },
};

const updateItem: WriteTool = {
  name: "update_item",
  group: "shop",
  description: "Change one item on the owner's lists: its name, price, description or other fields, its photo, or hide it (active:false) and show it again.",
  jsonShape: '{ "type": "update_item", "itemId": id from LISTS, "newName": string, "price": naira or null for no price, "fields": { only the fields to change }, "active": boolean, "photo": attachment number, "summary": string }',
  parameters: params(
    {
      itemId: str("ITEM id exactly as shown in LISTS."),
      newName: str("New name"),
      price: { type: ["number", "null"], description: "New price in naira as the owner gave it, or null to show no price." },
      fields: ITEM_FIELDS,
      active: bool("False hides it from the website; true shows it."),
      photo: PHOTO_ARG,
    },
    ["itemId"],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.lists) return null;
    const change = shapeItemUpdate(a, shared(st));
    if (!change || typeof change === "string") return change;
    if (!claim(st, `item:${change.itemId}`)) return null;
    return { type: "update_item", ...change, summary: summary || `Update “${change.itemName}”` };
  },
};

const removeItems: WriteTool = {
  name: "remove_items",
  group: "shop",
  description: "Take items off the owner's lists for good, when they ask to remove or delete them. For \"finished\" or \"not available today\" use update_item with active:false instead.",
  jsonShape: '{ "type": "remove_items", "itemIds": [ids from LISTS] }',
  parameters: params({ itemIds: ids("ITEM ids exactly as shown in LISTS.") }, ["itemIds"]),
  propose(a, st) {
    if (!st.snapshot.lists) return null;
    const gone = shapeItemRemoval(a, { lists: st.snapshot.lists, templateKey: st.snapshot.templateKey });
    if (typeof gone === "string") return gone;
    if (gone.items.some((i) => st.done.has(`item:${i.id}`))) return null;
    for (const i of gone.items) st.done.add(`item:${i.id}`);
    return { type: "remove_items", ...gone, summary: `Remove ${gone.items.length === 1 ? `“${gone.items[0]!.name}”` : `${gone.items.length} items`} from your ${gone.listLabel} list` };
  },
};

const updateShopSettings: WriteTool = {
  name: "update_shop_settings",
  group: "shop",
  description: "Change delivery fees, delivery areas, collection (pickup) and whether the shop is open. Fees must be ones the owner stated.",
  jsonShape:
    '{ "type": "update_shop_settings", "deliveryFee": naira for one fee everywhere, "sameEverywhere": true to replace the areas with that one fee, "areas": [{ "name": string, "fee": naira }] to add or change, "removeAreas": [names], "pickup": boolean, "pickupNote": string, "shopOpen": boolean }',
  parameters: params(
    {
      deliveryFee: num("One fee for every delivery, in naira. 0 for free delivery."),
      sameEverywhere: bool("True when the owner wants one fee instead of their delivery areas."),
      areas: { type: "array", description: "Delivery areas to add or change. The others stay.", items: { type: "object", properties: { name: str("Area name"), fee: num("Fee in naira") }, required: ["name", "fee"], additionalProperties: false } },
      removeAreas: ids("Names of areas to stop delivering to, as listed in DELIVERY."),
      pickup: bool("Whether customers can collect their order."),
      pickupNote: str("Where and when to collect, in the owner's words."),
      shopOpen: bool("False closes the whole shop for now; true opens it. Only when the owner says so."),
    },
    [],
  ),
  propose(a, st) {
    if (!st.snapshot.shopSettings) return null;
    const change = shapeSettings(a, st.snapshot.shopSettings, st.ownerText);
    if (!change || typeof change === "string") return change;
    if (!claim(st, "settings")) return "Put every delivery change in one go.";
    return { type: "update_shop_settings", ...change, summary: describeSettings(change) };
  },
};

const list = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()))] : []);

/** The products named by these ids, or null when one is not in the shop. */
function productsById(st: ProposalState, v: unknown) {
  const found = list(v).map((id) => st.snapshot.shop?.products.find((p) => p.id === id));
  return found.length && found.every((p) => p) ? found.map((p) => p!) : null;
}

const removeProducts: WriteTool = {
  name: "remove_products",
  group: "shop",
  description: "Delete products from the shop for good, when the owner asks to delete or remove them. For \"finished\" or \"not for now\" hide them with update_product active:false instead.",
  jsonShape: '{ "type": "remove_products", "productIds": [PRODUCT ids from SHOP] }',
  parameters: params({ productIds: ids("PRODUCT ids exactly as shown in SHOP.") }, ["productIds"]),
  propose(a, st) {
    if (!st.snapshot.shop) return null;
    const gone = productsById(st, a.productIds);
    if (!gone) return "I couldn't find that product in your shop. Which one should I delete?";
    if (gone.some((p) => st.done.has(`gone:${p.id}`))) return null;
    for (const p of gone) st.done.add(`gone:${p.id}`);
    return { type: "remove_products", products: gone.map((p) => ({ id: p.id, name: p.name, priceKobo: p.priceKobo })), summary: `Delete ${gone.length === 1 ? `“${gone[0]!.name}”` : `${gone.length} products`} from your shop` };
  },
};

const SORTS = { price_low: "cheapest first", price_high: "most expensive first", name: "A to Z" } as const;

const reorderProducts: WriteTool = {
  name: "reorder_products",
  group: "shop",
  description: "Change the order products show in the shop: put some first or last, in the order given, or sort them all. The others keep their order.",
  jsonShape: '{ "type": "reorder_products", "productIds": [PRODUCT ids in the order wanted], "place": "first"|"last", or "sort": "price_low"|"price_high"|"name" for the whole shop }',
  parameters: params(
    {
      productIds: ids("PRODUCT ids from SHOP, in the order the owner wants them."),
      place: { type: "string", enum: ["first", "last"], description: "Where they go. first by default." },
      sort: { type: "string", enum: Object.keys(SORTS), description: "Sort the whole shop instead of moving some products." },
    },
    [],
  ),
  propose(a, st) {
    const shop = st.snapshot.shop;
    if (!shop) return null;
    if (shop.total > shop.products.length) return "Your shop has too many products for me to arrange from here. You can move them on your Products page.";
    const sort = typeof a.sort === "string" && Object.hasOwn(SORTS, a.sort) ? (a.sort as keyof typeof SORTS) : null;
    const moved = sort ? [] : productsById(st, a.productIds);
    if (!moved) return "Which product should move, and where should it go?";
    const rest = shop.products.filter((p) => !moved.includes(p));
    const after = sort
      ? [...rest].sort((x, y) => (sort === "name" ? x.name.localeCompare(y.name) : sort === "price_low" ? x.priceKobo - y.priceKobo : y.priceKobo - x.priceKobo))
      : a.place === "last" ? [...rest, ...moved] : [...moved, ...rest];
    if (after.every((p, i) => p === shop.products[i])) return "Your products are already in that order.";
    if (!claim(st, "product-order")) return "Put the whole order in one go.";
    const names = moved.length === 1 ? `“${moved[0]!.name}”` : `${moved.length} products`;
    return { type: "reorder_products", products: after.map((p) => ({ id: p.id, name: p.name })), summary: sort ? `Arrange your shop ${SORTS[sort]}` : `Move ${names} to the ${a.place === "last" ? "end" : "front"} of your shop` };
  },
};

const markOrdersDone: WriteTool = {
  name: "mark_orders_done",
  group: "shop",
  description: "Mark paid orders as fulfilled, when the owner says they delivered them or the customer collected them. Only orders listed under PAID ORDERS NOT FINISHED YET.",
  jsonShape: '{ "type": "mark_orders_done", "references": [refs from PAID ORDERS NOT FINISHED YET] }',
  parameters: params({ references: ids("Order refs exactly as listed under PAID ORDERS NOT FINISHED YET.") }, ["references"]),
  propose(a, st) {
    const waiting = st.snapshot.waitingOrders;
    if (!waiting) return null;
    const orders = list(a.references).map((r) => waiting.find((o) => o.reference.toLowerCase() === r.toLowerCase()));
    if (!orders.length || orders.some((o) => !o)) return waiting.length ? "Which order did you finish? Tell me the customer's name." : "You have no paid orders waiting right now.";
    if (!claim(st, "orders-done")) return "Put every finished order in one go.";
    const done = orders.map((o) => o!);
    return { type: "mark_orders_done", orders: done, summary: done.length === 1 ? `Mark ${done[0]!.name ? `${done[0]!.name}'s order` : `order ${done[0]!.reference}`} as done` : `Mark ${done.length} orders as done` };
  },
};

const setMenuOrder: WriteTool = {
  name: "set_menu_order",
  group: "site",
  description: "Change the order of the links in the website's menu. Home, About and Contact keep their places; only the links listed in SITE MENU can move.",
  jsonShape: '{ "type": "set_menu_order", "pages": [keys from SITE MENU, in the order wanted] }',
  parameters: params({ pages: ids("Keys exactly as listed in SITE MENU, in the order the owner wants. Any left out follow after.") }, ["pages"]),
  propose(a, st) {
    const menu = st.snapshot.menu;
    if (!menu) return "I can't move menu links on your website yet. Message Sulva Sites support and they will do it for you.";
    if (menu.items.length < 2) return "Home, About and Contact stay where the design puts them, and there are no other links to move yet.";
    const first = list(a.pages).map((k) => menu.items.find((i) => i.key === k));
    if (!first.length || first.some((i) => !i)) return "Home, About and Contact stay where they are. Which of your other links should move?";
    const after = [...first.map((i) => i!), ...menu.items.filter((i) => !first.includes(i))];
    if (after.every((i, n) => i === menu.items[n])) return "Your menu is already in that order.";
    if (!claim(st, "menu-order")) return null;
    return { type: "set_menu_order", before: menu.saved, after, summary: `Menu order: ${after.map((i) => i.label).join(", ")}`.slice(0, 160) };
  },
};

const setColors: WriteTool = {
  name: "set_colors",
  group: "site",
  description: "Change the website's colours. Name them as #rrggbb; anything that would be hard to read is adjusted for you.",
  jsonShape: '{ "type": "set_colors", "main": "#rrggbb" for buttons and links, "dark": "#rrggbb" for the dark bands and footer, "background": "#rrggbb" for the page, "reset": true to go back to the design\'s own colours, "summary": string }',
  parameters: params(
    {
      main: str("#rrggbb for buttons, links and highlights."),
      dark: str("#rrggbb for the dark bands and the footer. White text sits on it."),
      background: str("#rrggbb for the page background. Only when the owner asks for the background."),
      reset: bool("True to go back to the design's own colours."),
    },
    [],
  ),
  propose(a, st, summary) {
    if (!st.snapshot.look) return null;
    const change = shapeColors(a, st.snapshot.templateKey, st.snapshot.look);
    if (!change || typeof change === "string") return change;
    if (!claim(st, "colors")) return null;
    return { type: "set_colors", ...change, summary: change.after === null ? "Go back to the design's own colours" : summary || "Change your website's colours" };
  },
};

const setLogo: WriteTool = {
  name: "set_logo",
  group: "site",
  description: "Use a file the owner attached as the website's logo, or remove the logo.",
  jsonShape: '{ "type": "set_logo", "photo": attachment number, or "remove": true }',
  parameters: params({ photo: { type: "integer", description: "Number of the owner's attached file." }, remove: bool("True to take the logo off the site.") }, []),
  propose(a, st) {
    const { look, businessName } = st.snapshot;
    if (!look) return null;
    const files = st.attachments.filter((f) => f.kind === "logo");
    const file = a.remove === true ? null : (fileAt(st, a.photo) ?? (files.length === 1 ? files[0]! : null));
    if (a.remove === true ? !look.logoAssetId : !file) return a.remove === true ? "There is no logo on your website right now." : "Send me your logo here as a picture and I'll put it on your website.";
    if (!claim(st, "logo")) return null;
    return { type: "set_logo", photo: file && { url: file.url, alt: `${businessName} logo` }, beforeAssetId: look.logoAssetId, summary: file ? "Use this as your logo" : "Take your logo off the website" };
  },
};

const setPageStatus: WriteTool = {
  name: "set_page_status",
  group: "site",
  description: "Publish a page (or its saved edits) so visitors can see it, or take a page off the website. Only when the owner asks.",
  jsonShape: '{ "type": "set_page_status", "page": page key, "publish": true to put it live, false to take it down }',
  parameters: params({ page: PAGE, publish: bool("True to put it live, false to take it down.") }, ["page", "publish"]),
  propose(a, st) {
    const page = findPage(st.snapshot, a.page);
    if (!page || typeof a.publish !== "boolean") return null;
    const ref = pageRef(st.snapshot, page);
    if (!a.publish && page.key === "home" && page.kind === "core") return "Your home page is the front door of your website, so it stays up. To take the whole website down, message Sulva Sites support.";
    if (a.publish && ref.pageLive) return `Your ${ref.pageLabel} page is already live, with nothing waiting to be published.`;
    if (!a.publish && page.status !== "published") return `Your ${ref.pageLabel} page is not live, so visitors can't see it.`;
    if (a.publish && !page.data.sections.length) return `Your ${ref.pageLabel} page is still empty. Shall I write it first?`;
    if (!claim(st, `page:${page.key}`)) return null;
    return { type: "set_page_status", ...ref, publish: a.publish, summary: a.publish ? (page.status === "published" ? `Put your saved changes to ${ref.pageLabel} live` : `Put your ${ref.pageLabel} page live`) : `Take your ${ref.pageLabel} page off the website` };
  },
};

const POST: JsonSchema = str("The post's address as listed in BLOG, without /blog/.");

function findPost(st: ProposalState, raw: unknown) {
  const slug = typeof raw === "string" ? raw.replace(/^.*\/blog\//, "").trim() : "";
  const post = st.snapshot.blog?.posts.find((p) => p.slug === slug);
  return post?.id ? { post, ref: { postId: post.id, postSlug: post.slug, postTitle: post.title, postLive: post.status === "published" } satisfies PostRef } : null;
}

const updateBlogPost: WriteTool = {
  name: "update_blog_post",
  group: "site",
  description: "Edit an existing blog post: title, intro, article text, topics, Google title and description, or its cover picture. Read it with get_blog_post first and send back the whole article when its text changes.",
  jsonShape:
    '{ "type": "update_blog_post", "post": post address from BLOG, "title": string, "excerpt": string, "body": the whole article html with your change, "tags": [string], "seoTitle": string, "seoDescription": string, "photo": attachment number for the cover, "summary": string } (only the parts to change)',
  parameters: params(
    {
      post: POST, title: str("New title"), excerpt: str("New one-sentence intro"),
      body: str("The whole article HTML with the change made. Keep every other paragraph and picture exactly as it is."),
      tags: { type: "array", items: { type: "string" }, description: "The full list of topics." },
      seoTitle: str("Google title"), seoDescription: str("Google description"),
      photo: { type: "integer", description: "Number of the attached photo to use as the cover." },
    },
    ["post"],
  ),
  propose(a, st, summary) {
    const hit = findPost(st, a.post);
    if (!hit) return "Which blog post do you mean?";
    if (!hit.post.content) return "I need to read that post first. Which one is it, by title?";
    const now = hit.post.content;
    const file = a.photo === undefined || a.photo === null ? null : fileAt(st, a.photo);
    const facts = assistantFacts(st.snapshot, [st.ownerText, ...Object.values(now).flat()].join("\n"));
    const change = shapePostUpdate(a, now, facts, file && { url: file.url, alt: now.title });
    if (!change || typeof change === "string") return change;
    if (!claim(st, `post:${hit.ref.postSlug}`)) return null;
    return { type: "update_blog_post", ...hit.ref, ...change, summary: summary || `Edit “${hit.ref.postTitle}”` };
  },
};

const setPostStatus: WriteTool = {
  name: "set_post_status",
  group: "site",
  description: "Publish a blog post, or take one off the website (it is kept as a draft). Only when the owner asks.",
  jsonShape: '{ "type": "set_post_status", "post": post address from BLOG, "publish": true to put it live, false to take it down }',
  parameters: params({ post: POST, publish: bool("True to put it live, false to take it down.") }, ["post", "publish"]),
  propose(a, st) {
    const hit = findPost(st, a.post);
    if (!hit) return "Which blog post do you mean?";
    if (typeof a.publish !== "boolean") return null;
    if (a.publish === hit.ref.postLive) return a.publish ? `“${hit.ref.postTitle}” is already live.` : `“${hit.ref.postTitle}” is not live, so visitors can't see it.`;
    if (!claim(st, `status:${hit.ref.postSlug}`)) return null;
    return { type: "set_post_status", ...hit.ref, publish: a.publish, summary: a.publish ? `Put “${hit.ref.postTitle}” live` : `Take “${hit.ref.postTitle}” off your blog` };
  },
};

/** Every write tool, keyed by the proposal type it produces. Adding a capability starts here. */
export const WRITE_TOOLS: { [K in ActionType]: WriteTool & { name: K } } = {
  edit_section: editSection as WriteTool & { name: "edit_section" },
  add_section: addSection as WriteTool & { name: "add_section" },
  remove_section: removeSection as WriteTool & { name: "remove_section" },
  move_section: moveSection as WriteTool & { name: "move_section" },
  set_photo: setPhoto as WriteTool & { name: "set_photo" },
  set_seo: setSeo as WriteTool & { name: "set_seo" },
  update_profile: updateProfile as WriteTool & { name: "update_profile" },
  add_page: addPage as WriteTool & { name: "add_page" },
  add_blog_post: addBlogPost as WriteTool & { name: "add_blog_post" },
  add_product: addProduct as WriteTool & { name: "add_product" },
  update_product: updateProduct as WriteTool & { name: "update_product" },
  set_stock: setStock as WriteTool & { name: "set_stock" },
  adjust_prices: adjustPrices as WriteTool & { name: "adjust_prices" },
  add_product_photos: addProductPhotos as WriteTool & { name: "add_product_photos" },
  add_items: addItems as WriteTool & { name: "add_items" },
  update_item: updateItem as WriteTool & { name: "update_item" },
  remove_items: removeItems as WriteTool & { name: "remove_items" },
  update_shop_settings: updateShopSettings as WriteTool & { name: "update_shop_settings" },
  remove_products: removeProducts as WriteTool & { name: "remove_products" },
  reorder_products: reorderProducts as WriteTool & { name: "reorder_products" },
  mark_orders_done: markOrdersDone as WriteTool & { name: "mark_orders_done" },
  set_menu_order: setMenuOrder as WriteTool & { name: "set_menu_order" },
  set_colors: setColors as WriteTool & { name: "set_colors" },
  set_logo: setLogo as WriteTool & { name: "set_logo" },
  set_page_status: setPageStatus as WriteTool & { name: "set_page_status" },
  update_blog_post: updateBlogPost as WriteTool & { name: "update_blog_post" },
  set_post_status: setPostStatus as WriteTool & { name: "set_post_status" },
};

export function writeToolList(): WriteTool[] {
  return Object.values(WRITE_TOOLS);
}

export function isWriteTool(name: unknown): name is ActionType {
  return typeof name === "string" && Object.hasOwn(WRITE_TOOLS, name);
}

/** Write tools as specs for a tool-calling model. */
export function writeToolSpecs(): ToolSpec[] {
  return writeToolList().map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

/** The JSON-in-text answer shape for models without tool calling. */
export function jsonActionShape(): string {
  return `{\n  "reply": string,\n  "actions": [\n${writeToolList().map((t) => `    ${t.jsonShape}`).join(",\n")}\n  ]\n}`;
}

/** Words that tell the owner to go and look at a change. */
const PROMISES = /\bcards?\b|\btap apply\b|\b(here (is|are)|i(?:'|’)ve (added|put|made|changed|updated|set))\b|\breview (it|them|and)\b/i;

/** Prices a proposal would save, to tell the ones the owner typed from the ones read in their file. */
function newPrices(a: AssistantAction): number[] {
  const all = a.type === "add_product" ? [a.product.priceKobo, a.product.compareAtKobo, ...a.product.variants.map((v) => v.priceKobo)]
    : a.type === "add_items" ? a.items.map((i) => i.price_kobo)
      : a.type === "update_product" ? [a.after.priceKobo, a.after.compareAtKobo]
        : a.type === "update_item" ? [a.after.priceKobo]
          : a.type === "adjust_prices" ? a.lines.map((l) => l.to)
            : [];
  return all.filter((k): k is number => typeof k === "number" && k > 0);
}

/** `also` names the changes that came with it, such as the old items a new menu replaces. */
export type ProposeResult = { ok: true; action: AssistantAction; also?: string[] } | { ok: false; reason: string };

/**
 * Validates proposals from either path, numbers them and enforces the per-answer caps. A proposal
 * is only ever a suggestion: the owner applies it from the panel.
 */
export class ProposalCollector {
  readonly actions: AssistantAction[] = [];
  private readonly st: ProposalState;
  private siteCount = 0;
  private shopCount = 0;
  /** Why the latest turned-down change was turned down, when the tool could say so in the owner's words. */
  refusal: string | null = null;
  /** The owner's own words, which are never swapped for plainer ones. */
  private readonly own: string;

  /** The owner attached a document whose text could not be read. */
  private unread = false;

  /** `fileText` is what was read from a menu or price list the owner attached. */
  constructor(snapshot: SiteSnapshot, ownerText: string, attachments: Attachment[] = [], fileText = "") {
    this.own = [ownerText, snapshot.businessName, snapshot.profile.tagline, snapshot.profile.description].filter(Boolean).join("\n");
    this.st = {
      snapshot,
      ownerText,
      said: ownerText,
      attachments,
      takenPhotoSlots: new Set(),
      facts: assistantFacts(snapshot, ownerText),
      takenKeys: snapshot.pages.map((p) => p.key),
      editedSections: new Set(),
      takenSlugs: (snapshot.shop?.products ?? []).map((x) => x.slug),
      takenNames: (snapshot.shop?.products ?? []).map((x) => x.name.trim().toLowerCase()),
      touchedProducts: new Set(),
      repriced: new Set(),
      takenPostSlugs: (snapshot.blog?.posts ?? []).map((x) => x.slug),
      takenPostTitles: (snapshot.blog?.posts ?? []).map((x) => x.title.trim().toLowerCase()),
      postCount: 0,
      hasProfileUpdate: false,
      done: new Set(),
      takenItems: new Set(),
    };
    this.readFile(fileText);
  }

  /** Adds the text of the owner's menu or price list: from here on its prices count as given. */
  readFile(text: string) {
    this.unread = !text && this.st.attachments.some((a) => a.kind === "document");
    if (!text || this.st.said.includes(text)) return;
    this.st.said = `${this.st.ownerText}\n${text}`;
    this.st.facts = assistantFacts(this.st.snapshot, this.st.said);
  }

  propose(name: unknown, args: unknown): ProposeResult {
    const first = this.proposeOne(name, args);
    if (name !== "add_items" || !isRecord(args)) return first;
    // A price list names dishes they already have: those get their new price instead of a second entry, and
    // when it is their whole new menu the ones missing from it come off. Each is its own card.
    const { repriced, missing, nothingNew } = matchExisting(args, this.st.snapshot.lists, this.st.said);
    // The new items were turned down (a price is missing, say): change nothing until that is settled.
    if (!first.ok && !nothingNew) return first;
    const more = [
      ...(repriced.length ? [this.proposeOne("adjust_prices", { prices: repriced })] : []),
      ...(missing.length ? [this.proposeOne("remove_items", { itemIds: missing })] : []),
    ].filter((r) => r.ok);
    if (!more.length) return first;
    // The new items take their place, so the list is not left empty.
    for (const r of more) if (first.ok && r.action.type === "remove_items") r.action.emptied = false;
    if (first.ok) return { ...first, also: more.map((r) => r.action.summary) };
    this.refusal = null;
    return { ...more[0]!, also: more.slice(1).map((r) => r.action.summary) };
  }

  private proposeOne(name: unknown, args: unknown): ProposeResult {
    if (!isWriteTool(name)) return { ok: false, reason: `There is no change called "${String(name).slice(0, 40)}".` };
    const tool: WriteTool = WRITE_TOOLS[name];
    const a = isRecord(args) ? args : {};
    if (tool.group === "shop" ? this.shopCount >= MAX_PRODUCT_ACTIONS : this.siteCount >= MAX_ACTIONS) {
      return { ok: false, reason: "That is as many changes as one answer can hold. Tell the owner to apply these first, then ask for the rest." };
    }
    const draft = tool.propose(a, this.st, plainWords(clip(a.summary, 160), this.own));
    if (typeof draft === "string") {
      this.refusal = draft;
      return { ok: false, reason: `Not proposed: ${draft}` };
    }
    if (!draft) {
      return {
        ok: false,
        reason:
          "Not proposed: it pointed at something that does not exist, changed nothing, repeated another change, or used a detail (price, number, contact) the owner did not give. Check the ids and numbers, or ask the owner.",
      };
    }
    if (tool.group === "shop") this.shopCount++;
    else this.siteCount++;
    const action = { ...draft, id: `a${this.actions.length + 1}` } as AssistantAction;
    if (this.st.said !== this.st.ownerText) {
      const typed = ownerNumbers(this.st.ownerText);
      if (newPrices(action).some((kobo) => !typed.has(kobo / 100))) action.fromFile = true;
    }
    this.actions.push(action);
    return { ok: true, action };
  }

  /** "20% on everything, but the bag to 15,000": the price the owner gave wins over the percentage. */
  private settlePrices(): AssistantAction[] {
    const own = new Set(this.actions.flatMap((a) => (a.type === "update_product" && ("priceKobo" in a.after || "compareAtKobo" in a.after) ? [a.productId] : a.type === "update_item" && "priceKobo" in a.after ? [a.itemId] : [])));
    return this.actions.flatMap((a) => {
      if (a.type !== "adjust_prices" || !a.lines.some((l) => own.has(l.productId))) return [a];
      const next = { ...a, lines: a.lines.filter((l) => !own.has(l.productId)) };
      return next.lines.length ? [{ ...next, summary: describePriceAdjust(next) }] : [];
    });
  }

  result(reply: unknown): AssistantResult {
    const text = typeof reply === "string" ? plainReply(reply, this.own).slice(0, MAX_REPLY_CHARS) : "";
    // The reply was written as if the change had gone through; the owner would look for a card that is not there.
    if (!this.actions.length && this.refusal && PROMISES.test(text)) {
      return { reply: this.unread ? "I couldn't read that file clearly. Send a closer, brighter photo of it, or type the items and prices here and I'll add them." : this.refusal, actions: [] };
    }
    const fallback = this.actions.length
      ? "Here is what I suggest. Review each change and tap Apply on the ones you like."
      : "I did not get that one. Try saying it another way, like you would to a friend: \"change my phone number\" or \"make the first page shorter\".";
    return { reply: text || fallback, actions: this.settlePrices() };
  }
}

/**
 * Turns a JSON-in-text answer into validated actions. Anything malformed, pointing at a page or
 * section that does not exist, or making no change is dropped rather than shown to the owner.
 */
export function parseAssistantOutput(raw: unknown, snapshot: SiteSnapshot, ownerText = "", attachments: Attachment[] = [], fileText = ""): AssistantResult & { refusal: string | null } {
  const collector = new ProposalCollector(snapshot, ownerText, attachments, fileText);
  const obj = isRecord(raw) ? raw : {};
  const rawActions = Array.isArray(obj.actions) ? obj.actions.slice(0, (MAX_ACTIONS + MAX_PRODUCT_ACTIONS) * 2) : [];
  for (const a of rawActions) if (isRecord(a)) collector.propose(a.type, a);
  // One answer, no second turn: the reply was written before the change was turned down, so it may promise one.
  return { ...collector.result(collector.actions.length === 0 && collector.refusal ? collector.refusal : obj.reply), refusal: collector.refusal };
}

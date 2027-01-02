// What the owner said they sell at signup → rows for the Shop tab or the price-list tab their design has,
// so nobody types their prices twice. Pure: relative imports only (Node test runner).
import type { PageData } from "../pageSchema.ts";
import { uniqueProductSlug } from "../ai/shopAssistant.ts";
import { kindDefForTemplate, kindsForTemplate } from "../businessData/kinds.ts";
import type { BusinessItemInput, BusinessKind } from "../businessData/types.ts";
import { templateSupportsShop } from "../../templates/meta.ts";
import { shopOnByDefault } from "../shop/autoEnable.ts";
import type { OwnerDetails, ParsedDetails } from "./ownerDetails.ts";
import { readPrice, type Price } from "./priceList.ts";

export type StartingProduct = {
  name: string; slug: string; description: string | null; images: []; price_kobo: number; active: boolean; featured: false; position: number;
};
export type StartingItem = BusinessItemInput & { kind: BusinessKind; position: number };
/** A hotel's room type, for the Bookings tab. */
export type StartingRoom = {
  kind: "room"; name: string; description: string; price_kobo: number; capacity: number; max_guests: number; position: number; active: boolean;
};
export type StartingItems = {
  products: StartingProduct[];
  items: StartingItem[];
  rooms: StartingRoom[];
  /** Plain sentences for the owner about anything that needs a second look. */
  notes: string[];
};

type Input = { templateKey: string; sellOnline: boolean; details: ParsedDetails; pages: PageData[] };

const clip = (s: string, max: number) => (s.length <= max ? s.trim() : s.slice(0, max - 1).replace(/\s+\S*$/, "") + "…");
const LOOKS_PRICED = /₦|\bNGN\b|\bnaira\b|\d,\d{3}\b|\d+k\b/i;

/** The kind of row the owner's offer becomes, or null when this design has no price list. Never the timetable: its rows need a day and time. */
function offerKind(templateKey: string): BusinessKind | null {
  return kindsForTemplate(templateKey).find((k) => k !== "timetable_slot" && kindDefForTemplate(k, templateKey).target === "services") ?? null;
}

/** True when the offer goes in the shop. A restaurant that sells online sells its dishes there, so there is one list to keep, not two. */
export function offerIsProducts(templateKey: string, sellOnline: boolean): boolean {
  return shopOnByDefault(templateKey) || (templateSupportsShop(templateKey) && sellOnline);
}

/** What the site's own pages say about each item, so the price list does not replace that copy with a bare price. */
function writtenCopy(pages: PageData[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const page of pages) {
    for (const s of page.sections) {
      if (s.type !== "services") continue;
      for (const it of s.items) {
        const key = it.title.trim().toLowerCase();
        const desc = it.desc?.trim();
        if (key && desc && !out.has(key) && !LOOKS_PRICED.test(desc)) out.set(key, desc);
      }
    }
  }
  return out;
}

const sentence = (s: string) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1).replace(/\.$/, "")}.` : "");
/** "Starting price." / "Price per kg." beside the amount, so ₦15,000 is never read as the full price when it isn't. */
function priceWords(p: Price | null, raw: string): string {
  if (!p) return raw ? sentence(`Price: ${raw}`) : "";
  // The note of a range is the whole price as typed.
  if (p.from && /\d/.test(p.note)) return sentence(`Price: ${p.note}`);
  return [p.from ? "Starting price." : "", sentence(/^(?:per|each|a|an)\b/i.test(p.note) ? `Price ${p.note}` : p.note)].filter(Boolean).join(" ");
}

const join = (parts: string[], max: number) => clip(parts.filter(Boolean).join(" "), max);
/** Takes "Duration: 4 hours" back out of the description it was appended to, once it has a field of its own. */
function without(text: string, label: string, value?: string): string {
  const part = `${label}: ${value}`;
  if (!value) return text;
  const rest = text.startsWith(part) ? text.slice(part.length).replace(/^\.\s*/, "") : text.replace(`. ${part}`, "");
  // Appending the field dropped the description's own full stop.
  return rest && rest !== text && !/[.!?…]$/.test(rest) ? `${rest}.` : rest;
}

function offerRows(d: OwnerDetails, kind: BusinessKind, templateKey: string, copy: Map<string, string>): StartingItem[] {
  const def = kindDefForTemplate(kind, templateKey);
  const max = (key: string) => def.fields.find((f) => f.key === key)?.max ?? 0;
  return d.services.map((s, position) => {
    const price = def.priceLabel ? readPrice(s.price) : null;
    const data: Record<string, unknown> = {};
    let own = s.description;
    for (const [key, label] of [["duration", "Duration"], ["category", "Category"]] as const) {
      if (!s[key] || !max(key)) continue;
      data[key] = clip(s[key], max(key));
      own = without(own, label, s[key]);
    }
    const description = join([priceWords(price, s.price), own || copy.get(s.name.toLowerCase()) || ""], max("description"));
    if (description) data.description = description;
    return { kind, position, name: s.name, price_kobo: price?.kobo ?? null, data, active: true };
  });
}

/** Cars and properties the owner priced. Listings without a price stay as the writer put them on the page. */
function listingRows(d: OwnerDetails, templateKey: string): StartingItem[] {
  if (!(kindsForTemplate(templateKey) as string[]).includes("project")) return [];
  if (!kindDefForTemplate("project", templateKey).priceLabel || !d.projects.some((p) => p.price)) return [];
  return d.projects.map((p, position) => {
    const price = readPrice(p.price ?? "");
    const own = without(without(p.description, "Price", p.price), "Location", p.location);
    const description = join([priceWords(price, p.price ?? ""), own], 600);
    return {
      kind: "project", position, name: p.title, price_kobo: price?.kobo ?? null, active: true,
      data: { ...(p.location ? { location: p.location } : {}), ...(description ? { description } : {}) },
    };
  });
}

const GUESTS = /\b(?:sleeps|for|guests?:?|up to)\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:guests?|people|persons?|adults)\b/i;

/** Guests book and pay the exact price, so a room whose price is missing or only a "from" price waits for the owner. */
function roomRows(d: OwnerDetails, copy: Map<string, string>): { rooms: StartingRoom[]; notes: string[] } {
  const rooms = d.services.map((s, position): StartingRoom => {
    const price = readPrice(s.price);
    const guests = GUESTS.exec(`${s.name} ${s.description}`);
    return {
      kind: "room", position, name: clip(s.name, 120), price_kobo: price?.kobo ?? 0, capacity: 1,
      max_guests: Math.min(50, Math.max(1, Number(guests?.[1] ?? guests?.[2]) || 2)),
      description: join([price?.from && !price.note ? "" : priceWords(price, s.price), s.description || copy.get(s.name.toLowerCase()) || ""], 600),
      active: !!price && !price.from,
    };
  });
  if (!rooms.length) return { rooms, notes: [] };
  const waiting = rooms.filter((r) => !r.active).length;
  return { rooms, notes: [
    `Your ${rooms.length === 1 ? "room is" : "rooms are"} in the Bookings tab. Set how many of each you have, then switch on online booking.`,
    ...(waiting ? [`${waiting === 1 ? "1 room needs" : `${waiting} rooms need`} an exact price for one night before guests can book ${waiting === 1 ? "it" : "them"}.`] : []),
  ] };
}

const count = (n: number) => (n === 1 ? "1 product" : `${n} products`);

export function startingItems(i: Input): StartingItems {
  const out: StartingItems = { products: [], items: [], rooms: [], notes: [] };
  if (i.details.kind !== "json") return out;
  const d = i.details.details;
  const seen = new Set<string>();
  const services = d.services.filter((s) => !seen.has(s.name.toLowerCase()) && seen.add(s.name.toLowerCase()));
  const copy = writtenCopy(i.pages);

  if (offerIsProducts(i.templateKey, i.sellOnline)) {
    const slugs: string[] = [];
    let unpriced = 0;
    for (const s of services) {
      const price = readPrice(s.price);
      // A product must have a price, and ₦0 would let it be bought for nothing.
      if (!price) { unpriced++; continue; }
      const slug = uniqueProductSlug(s.name, slugs);
      slugs.push(slug);
      out.products.push({
        name: s.name, slug, images: [], price_kobo: price.kobo, featured: false, position: out.products.length,
        // No "Starting price." here: it would still be there after the owner sets the exact price.
        description: join([price.from && !price.note ? "" : priceWords(price, s.price), s.description || copy.get(s.name.toLowerCase()) || ""], 600) || null,
        // The shop charges exactly this amount, so a "from" price waits for the owner to confirm it.
        active: !price.from,
      });
    }
    const hidden = out.products.filter((p) => !p.active).length;
    if (hidden) out.notes.push(`${count(hidden)} had a "from" price or a price range. We saved ${hidden === 1 ? "it" : "them"} in your Shop tab but kept ${hidden === 1 ? "it" : "them"} hidden, so nobody pays the wrong amount. Set the exact price, then show ${hidden === 1 ? "it" : "them"}.`);
    if (unpriced) out.notes.push(`${count(unpriced)} had no clear price in naira, so ${unpriced === 1 ? "it isn't" : "they aren't"} in your shop yet. Add ${unpriced === 1 ? "it" : "them"} in your Shop tab.`);
    return out;
  }

  if (i.templateKey === "t18") return { ...out, ...roomRows({ ...d, services }, copy) };

  const kind = offerKind(i.templateKey);
  if (kind) out.items.push(...offerRows({ ...d, services }, kind, i.templateKey, copy));
  out.items.push(...listingRows(d, i.templateKey));
  return out;
}

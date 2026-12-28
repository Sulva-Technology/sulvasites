// Marketplace rules shared by the server and the pages. Pure: relative imports only.
import { isCategory, isCity } from "./places.ts";

/** The whole-platform goal and the size of a city-and-category group worth opening. */
export const CLIENT_GOAL = 500;
export const SELLERS_TO_OPEN = 5;
export const RESULTS_PER_PAGE = 24;
export const SELLERS_PER_PAGE = 25;

/**
 * Off unless NEXT_PUBLIC_MARKETPLACE_SELLERS is "on": owners are not asked to join, at signup or in the dashboard.
 * The team's pages do not depend on it, and there is no public marketplace page to switch on.
 */
export function sellersInvited(value = process.env.NEXT_PUBLIC_MARKETPLACE_SELLERS): boolean {
  return value === "on";
}

export type ListingInput = { city: string | null; category: string | null; join: boolean };

export function parseListing(body: unknown): { ok: true; value: ListingInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request." };
  const b = body as Record<string, unknown>;
  const city = b.city || null;
  const category = b.category || null;
  if (city !== null && !isCity(city)) return { ok: false, error: "Choose a city from the list." };
  if (category !== null && !isCategory(category)) return { ok: false, error: "Choose a category from the list." };
  if (typeof b.join !== "boolean") return { ok: false, error: "Invalid request." };
  if (b.join && (!city || !category)) return { ok: false, error: "Choose your city and category first." };
  return { ok: true, value: { city, category, join: b.join } };
}

export type Listing = {
  city: string | null; category: string | null; joined: boolean; verified: boolean; renamed: boolean;
  published: boolean; live: boolean; billing: string; listed: boolean;
};

/** Where a business stands, in the owner's words. */
export function listingStatus(l: Listing): { tone: "live" | "draft" | "warn" | "neutral"; label: string; note: string } {
  if (!l.joined) return { tone: "neutral", label: "Not joined", note: "Your business won't be listed." };
  if (!l.published) return { tone: "warn", label: "Site not published", note: "Publish your website so it can be listed." };
  if (!l.live) return { tone: "warn", label: "Plan paused", note: "Your place is kept. It needs a running plan to be listed." };
  if (l.billing === "trialing") return { tone: "draft", label: "Joined", note: "You'll be ready to list once your free trial becomes a paid plan." };
  if (l.renamed) return { tone: "draft", label: "Being checked", note: "Your business name changed, so we're checking it again." };
  if (!l.verified) return { tone: "draft", label: "Being checked", note: "We check every business before listing it." };
  return { tone: "live", label: "Ready", note: "You'll be listed when the marketplace opens." };
}

export type SearchRow = {
  kind: "product" | "service" | "business"; site_id: string; slug: string; business_name: string; city: string; category: string;
  item_name: string | null; item_slug: string | null; price_kobo: number | null; from_price: boolean; image: string | null; total: number;
};

/** The page on the client's own site that sells this result. */
export function resultPath(r: Pick<SearchRow, "kind" | "item_slug">): string {
  return r.kind === "product" && r.item_slug ? `/shop/${r.item_slug}` : "/";
}

export type Overview = {
  clients: { published: number; paying: number; managed: number; trial: number; unplaced: number };
  sellers: { joined: number; waiting: number; listed: number };
  places: Array<{ city: string; category: string; placed: number; joined: number; listed: number }>;
  month: { visits: number; orders: number; paidOrders: number; paidKobo: number };
};

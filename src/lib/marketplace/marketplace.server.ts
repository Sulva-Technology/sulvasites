import type { SupabaseClient } from "@supabase/supabase-js";

import { kindsForTemplate } from "@/lib/businessData/kinds";
import { primaryHost } from "@/lib/hostRouting";
import { platformDomain } from "@/lib/hostSite";
import { TEMPLATE_META, templateSupportsShop } from "@/templates/meta";

import { RESULTS_PER_PAGE, resultPath, SELLERS_PER_PAGE, type Listing, type ListingInput, type Overview, type SearchRow } from "./core";
import { findCity, guessCategory, splitQuery } from "./places";

export type Failure = { ok: false; status: number; error: string };

/** Migration 048 has not been run yet. */
export function notInstalled(e: { code?: string } | null): boolean {
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes(e?.code ?? "");
}

export function failure(e: { code?: string }, step: string): Failure {
  if (notInstalled(e)) return { ok: false, status: 503, error: "The marketplace needs a database update (migration 048)." };
  console.error("[marketplace] failed", { step, code: e.code });
  return { ok: false, status: 500, error: "Something went wrong. Please try again." };
}

type SellerRow = {
  site_id: string; slug: string; template_key: string; business_name: string; city: string | null; category: string | null;
  opted_in_at: string | null; verified: boolean; renamed: boolean; published: boolean; billing: string; live: boolean; listed: boolean;
};
const toListing = (r: SellerRow): Listing => ({
  city: r.city, category: r.category, joined: r.opted_in_at !== null, verified: r.verified, renamed: r.renamed,
  published: r.published, live: r.live, billing: r.billing, listed: r.listed,
});

/** A site's saved choices, or our guess at its city and category when nothing is saved. */
export async function loadListing(db: SupabaseClient, siteId: string): Promise<{ ok: true; listing: Listing | null; guess: { city: string | null; category: string | null } } | Failure> {
  const { data, error } = await db.from("marketplace_sellers").select("*").eq("site_id", siteId).maybeSingle();
  if (error) return failure(error, "listing");
  const row = data as SellerRow | null;
  if (row?.city && row.category) return { ok: true, listing: toListing(row), guess: { city: row.city, category: row.category } };
  const [{ data: site }, { data: p }] = await Promise.all([
    db.from("sites").select("template_key").eq("id", siteId).maybeSingle(),
    db.from("business_profiles").select("business_name, tagline, address").eq("site_id", siteId).maybeSingle(),
  ]);
  return {
    ok: true,
    listing: row && toListing(row),
    guess: {
      city: row?.city ?? findCity(p?.address ?? "")?.key ?? null,
      category: row?.category ?? guessCategory(p?.business_name ?? "", p?.tagline ?? "", site?.template_key ?? ""),
    },
  };
}

export async function saveListing(db: SupabaseClient, siteId: string, userId: string, i: ListingInput): Promise<{ ok: true } | Failure> {
  const { error } = await db.rpc("save_marketplace_listing", { p_site: siteId, p_city: i.city, p_category: i.category, p_join: i.join, p_user: userId });
  return error ? failure(error, "save") : { ok: true };
}

/**
 * Files a new site under the city and category its owner's signup answers point to. `join` is the owner's own tick.
 * Never throws. Returns a sentence for the owner when they asked to join and that could not be saved.
 */
export async function placeNewSite(
  db: SupabaseClient, siteId: string, userId: string,
  i: { businessName: string; whatTheyDo: string; city: string; templateKey: string; join: boolean },
): Promise<string | null> {
  const city = findCity(i.city)?.key ?? null;
  const category = guessCategory(i.businessName, i.whatTheyDo, i.templateKey);
  const join = i.join && city !== null && category !== null;
  const saved = await saveListing(db, siteId, userId, { city, category, join }).catch(() => ({ ok: false }));
  return i.join && !(join && saved.ok) ? "To finish joining the marketplace, choose your city and category from your dashboard." : null;
}

export async function loadOverview(db: SupabaseClient): Promise<{ ok: true; overview: Overview } | Failure> {
  const { data, error } = await db.rpc("marketplace_overview");
  return error ? failure(error, "overview") : { ok: true, overview: data as Overview };
}

/** Each site's own web address: its custom domain, else its subdomain. */
async function siteOrigins(db: SupabaseClient, sites: Array<{ site_id: string; slug: string }>): Promise<Map<string, string>> {
  const ids = [...new Set(sites.map((s) => s.site_id))];
  const { data, error } = ids.length
    ? await db.from("domains").select("site_id, hostname, created_at").eq("status", "active").in("site_id", ids)
    : { data: [], error: null };
  if (error) console.error("[marketplace] domains not loaded", { code: error.code }); // subdomains still work
  const domains = (data ?? []) as Array<{ site_id: string; hostname: string; created_at: string }>;
  return new Map(sites.map((s) => [s.site_id, `https://${primaryHost(s.slug, domains.filter((d) => d.site_id === s.site_id), platformDomain())}`]));
}

export type SellerForReview = Listing & {
  siteId: string; name: string; url: string; joinedAt: string | null; phone: string | null; email: string | null; address: string | null;
};

export async function loadSellers(db: SupabaseClient, which: "waiting" | "verified", page: number): Promise<{ ok: true; sellers: SellerForReview[]; total: number } | Failure> {
  const from = page * SELLERS_PER_PAGE;
  const { data, error, count } = await db.from("marketplace_sellers").select("*", { count: "exact" })
    .not("opted_in_at", "is", null).eq("verified", which === "verified")
    .order("opted_in_at").order("site_id").range(from, from + SELLERS_PER_PAGE - 1);
  if (error) return failure(error, "sellers");
  const rows = (data ?? []) as SellerRow[];
  const [origins, contacts] = await Promise.all([
    siteOrigins(db, rows),
    db.from("business_profiles").select("site_id, phone, whatsapp, email, address").in("site_id", rows.map((r) => r.site_id)),
  ]);
  if (contacts.error) return failure(contacts.error, "contacts");
  const byId = new Map((contacts.data ?? []).map((c) => [c.site_id as string, c]));
  return {
    ok: true,
    total: count ?? 0,
    sellers: rows.map((r) => {
      const c = byId.get(r.site_id);
      return {
        ...toListing(r), siteId: r.site_id, name: r.business_name, url: origins.get(r.site_id)!, joinedAt: r.opted_in_at,
        phone: c?.whatsapp || c?.phone || null, email: c?.email ?? null, address: c?.address ?? null,
      };
    }),
  };
}

/** What the admin saw on screen travels with the decision, so a listing that changed meanwhile is not approved. */
export async function verifySeller(
  db: SupabaseClient, adminId: string, i: { siteId: string; ok: boolean; name: string; city: string; category: string },
): Promise<{ ok: true } | Failure> {
  const { data, error } = await db.rpc("verify_marketplace_listing", {
    p_site: i.siteId, p_admin: adminId, p_ok: i.ok, p_name: i.name, p_city: i.city, p_category: i.category,
  });
  if (error) return failure(error, "verify");
  return data === true ? { ok: true } : { ok: false, status: 409, error: "This business just changed its details. Check it again." };
}

const SHOPS = TEMPLATE_META.filter((t) => templateSupportsShop(t.key)).map((t) => t.key);
/** Things a shopper can buy or book. Class times and staff profiles are not listed. */
const KINDS = Object.fromEntries(TEMPLATE_META.map((t) => [t.key, kindsForTemplate(t.key).filter((k) => k !== "timetable_slot" && k !== "doctor")]));

export type SearchResult = {
  kind: SearchRow["kind"]; siteId: string; business: string; city: string; category: string;
  title: string; priceKobo: number | null; fromPrice: boolean; image: string | null; url: string;
};

/** `city` in the reply is the one used, which may have come from the words ("cakes in Ibadan"). */
export async function searchMarketplace(
  db: SupabaseClient, i: { query: string; city: string | null; category: string | null; page: number },
): Promise<{ ok: true; results: SearchResult[]; total: number; city: string | null } | Failure> {
  const { words, city } = splitQuery(i.query, i.city);
  const { data, error } = await db.rpc("marketplace_search", {
    p_query: words, p_city: city, p_category: i.category, p_kinds: KINDS, p_shops: SHOPS, p_limit: RESULTS_PER_PAGE, p_offset: i.page * RESULTS_PER_PAGE,
  });
  if (error) return failure(error, "search");
  const rows = (data ?? []) as SearchRow[];
  const origins = await siteOrigins(db, rows);
  return {
    ok: true,
    city,
    total: Number(rows[0]?.total ?? 0),
    results: rows.map((r) => ({
      kind: r.kind, siteId: r.site_id, business: r.business_name, city: r.city, category: r.category,
      title: r.item_name ?? r.business_name, priceKobo: r.price_kobo === null ? null : Number(r.price_kobo), fromPrice: r.from_price,
      image: r.image?.startsWith("https://") ? r.image : null, url: `${origins.get(r.site_id)}${resultPath(r)}`,
    })),
  };
}

/** Marks a saved order as sent by the marketplace. The order stands whatever happens here. */
export async function markOrderSource(db: SupabaseClient, orderId: string): Promise<void> {
  const { error } = await db.from("orders").update({ source: "marketplace" }).eq("id", orderId);
  if (error) console.error("[marketplace] order not marked", { order: orderId, code: error.code });
}

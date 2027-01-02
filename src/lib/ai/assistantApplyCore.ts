// Applies (and undoes) an approved "Ask AI" proposal against a given Supabase client. The browser
// passes the signed-in user's client (RLS applies); the WhatsApp bot passes a service client after
// checking the sender owns the site. Only content changes: a live page stays live, a draft stays a draft.
import type { SupabaseClient } from "@supabase/supabase-js";

import { validatePageData, type PageData, type Section } from "@/lib/pageSchema";
import { attachmentFolder, attachmentUrlPrefix } from "@/lib/ai/agent/attachments";
import { placePhoto } from "@/lib/ai/agent/photoPlacement";
import { sameData as same } from "@/lib/sharedContent";
import { carryToOtherPages, editorData, liveData, loadSitePages, type PageTable, type SitePage } from "@/lib/sitePages";
import { slugify } from "@/lib/slugify";
import { ensureShopEnabled } from "@/lib/shop/autoEnable";
import { uniquePageKey } from "@/templates/pagePresets";

import {
  PROFILE_COLUMNS,
  profileFromRow,
  profileUpdatePayload,
  type AssistantAction,
  type ProfileFields,
  type PostContent,
  uniquePostSlug,
} from "./siteAssistant";
import type { BusinessItemInput } from "@/lib/businessData/types";
import type { ItemFields } from "./listItems";
import { settingsFromRow, settingsToRow, type ShopSettings } from "./shopSettings";
import { cleanPalette, samePalette } from "./siteColors";
import type { ThemeSemanticColors } from "@/lib/templateTheme";
import { priceGroups, type PriceGroup } from "./priceAdjust";
import {
  STANDARD_VARIANT,
  fieldsToColumns,
  isAllowedProductImageUrl,
  productMatches,
  productRow,
  uniqueProductSlug,
  variantRows,
} from "./shopAssistant";

/** What to put back if the owner taps Undo. */
export type UndoRecord =
  | { kind: "page"; table: "pages" | "extra_pages"; id: string; prev: PageData; written: PageData; /** The page as it was shown, with shared lists filled in. */ shown?: PageData }
  | { kind: "new_page"; id: string; written: PageData }
  | { kind: "profile"; before: ProfileFields; after: ProfileFields }
  | { kind: "product"; id: string; categoryId: string | null }
  | { kind: "product_update"; id: string; prev: Record<string, unknown>; next: Record<string, unknown>; categoryId: string | null }
  | { kind: "stock"; changes: Array<{ variantId: string; created: boolean; before: number | null; after: number | null }> }
  | { kind: "prices"; groups: PriceGroup[] }
  | { kind: "blog_post"; id: string; title: string; body: string; published: boolean }
  | { kind: "product_photos"; id: string; urls: string[] }
  | { kind: "new_items"; ids: string[] }
  | { kind: "item_update"; id: string; before: ItemFields; after: ItemFields }
  | { kind: "removed_items"; rows: Record<string, unknown>[] }
  | { kind: "removed_products"; products: Record<string, unknown>[]; variants: Record<string, unknown>[] }
  | { kind: "product_order"; before: Array<{ id: string; position: number }>; after: string[] }
  | { kind: "menu_order"; before: string[] | null; after: string[] }
  | { kind: "shop_settings"; before: Partial<ShopSettings>; after: Partial<ShopSettings> }
  | { kind: "colors"; templateKey: string; before: ThemeSemanticColors | null; after: ThemeSemanticColors | null }
  | { kind: "logo"; before: string | null; after: string | null }
  | { kind: "page_status"; table: PageTable; id: string; publish: boolean; prevStatus: string; prevLive: PageData; prevDraft: PageData | null; written: PageData; shown: { before: PageData; after: PageData }; publishedAt: string | null }
  | { kind: "post_update"; id: string; before: Partial<PostContent>; after: Partial<PostContent> }
  | { kind: "post_status"; id: string; publish: boolean; publishedAt: string | null };

/** Saves a palette for one design, if the saved one is still `before`. Returns why not, or null. */
export type SaveColors = (siteId: string, templateKey: string, before: ThemeSemanticColors | null, after: ThemeSemanticColors | null) => Promise<string | null>;

/** Choices made in the panel that are not part of the proposal itself. */
export type ApplyOptions = {
  /** Which suggested photo to use for a new product; null = none. Defaults to the first. */
  imageIndex?: number | null;
  /** Which picture an attached photo replaces; null = add it beside the others. Defaults to the suggested one. */
  photoSlot?: number | null;
  /** Rounding for adjust_prices, in naira. Defaults to the suggested one. */
  roundTo?: number | null;
  /** add_items: bring along what the page shows now. Defaults to yes. */
  keepCurrent?: boolean;
  /** How colours are saved. The browser goes through a server route, because owners cannot write them directly. */
  saveColors?: SaveColors;
};

export type ApplyResult = { ok: true; key: string; /** null when it cannot be taken back. */ undo: UndoRecord | null } | { ok: false; error: string };
export type UndoResult = { ok: true } | { ok: false; error: string };

const STALE =
  "This part of the page changed after I suggested the edit, so I didn't overwrite it. Ask me again to get a fresh suggestion.";
const PRICES_STALE = "Some of these prices changed after I suggested this, so I left them all as they are. Ask me again to get a fresh suggestion.";
const PRICES_UNDO_STALE = "Some of these prices were changed again after this, so I left them all alone. Change them on your dashboard instead.";
const UNDO_STALE = "This was edited again after it was applied, so I left it alone. Change it in the editor instead.";

/** Where `before` is now: its original slot, else its only exact match (earlier edits may have shifted it). */
function locate(sections: Section[], before: Section, hint: number): number {
  if (same(sections[hint], before)) return hint;
  const hits = sections.map((s, i) => (same(s, before) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0]! : -1;
}

function tableFor(kind: "core" | "extra") {
  return kind === "core" ? "pages" : "extra_pages";
}

async function applyProfile(db: Db, siteId: string, action: Extract<AssistantAction, { type: "update_profile" }>): Promise<ApplyResult> {
  const { data: row, error } = await db.from("business_profiles").select(PROFILE_COLUMNS).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  const current = profileFromRow(row as Record<string, unknown> | null);
  for (const [f, v] of Object.entries(action.before)) {
    if ((current[f as keyof ProfileFields] ?? "") !== v) {
      return { ok: false, error: "Your business details changed after I suggested this. Ask me again for a fresh suggestion." };
    }
  }
  const { error: updateError } = await db
    .from("business_profiles")
    .update(profileUpdatePayload(row as Record<string, unknown> | null, action.after))
    .eq("site_id", siteId);
  if (updateError) return { ok: false, error: updateError.message };
  return { ok: true, key: "profile", undo: { kind: "profile", before: action.before, after: action.after } };
}

const PRODUCT_STALE = "This product changed after I suggested the edit, so I didn't overwrite it. Ask me again for a fresh suggestion.";

export type Db = SupabaseClient;

/** Finds a category by name (any case) or creates it. Returns its id and whether it was created. */
async function resolveCategory(db: Db, siteId: string, name: string): Promise<{ id: string; created: boolean }> {
  const { data, error } = await db.from("product_categories").select("id, name, slug").eq("site_id", siteId);
  if (error) throw error;
  const rows = (data ?? []) as Array<{ id: string; name: string; slug: string }>;
  const hit = rows.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (hit) return { id: hit.id, created: false };
  const base = slugify(name) || "category";
  const taken = new Set(rows.map((c) => c.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  const ins = await db.from("product_categories").insert({ site_id: siteId, name, slug, position: rows.length }).select("id").single();
  if (ins.error) throw ins.error;
  return { id: ins.data.id as string, created: true };
}

async function productImage(action: Extract<AssistantAction, { type: "add_product" }>, opts: ApplyOptions) {
  const index = opts.imageIndex === undefined ? 0 : opts.imageIndex;
  const choice = index === null ? undefined : action.imageOptions[index];
  if (!choice) return [];
  // Owner photos are already in the site's storage (uploaded when attached); older chats used "upload:N".
  if (choice.url.startsWith("upload:")) throw new Error("Your photo is no longer attached. Attach it again or pick a suggested photo.");
  const host = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
    } catch {
      return "";
    }
  })();
  if (!isAllowedProductImageUrl(choice.url, host ? [host] : [])) return [];
  return [{ url: choice.url, alt: action.product.name }];
}

async function applyAddProduct(db: Db, siteId: string, action: Extract<AssistantAction, { type: "add_product" }>, opts: ApplyOptions): Promise<ApplyResult> {
  const images = await productImage(action, opts);

  const existing = await db.from("products").select("slug").eq("site_id", siteId);
  if (existing.error) return { ok: false, error: existing.error.message };
  const slugs = (existing.data ?? []).map((r) => (r as { slug: string }).slug);
  const slug = uniqueProductSlug(action.product.name, slugs);

  let categoryId: string | null = null;
  let createdCategory: string | null = null;
  if (action.product.category) {
    const c = await resolveCategory(db, siteId, action.product.category);
    categoryId = c.id;
    if (c.created) createdCategory = c.id;
  }

  const { data, error } = await db
    .from("products")
    .insert(productRow(siteId, { ...action.product, slug }, categoryId, images, slugs.length))
    .select("id")
    .single();
  if (error) {
    if (createdCategory) await db.from("product_categories").delete().eq("id", createdCategory);
    return { ok: false, error: (error as { code?: string }).code === "23505" ? "A product with that name already exists." : error.message };
  }
  const id = data.id as string;

  if (action.product.variants.length) {
    const { error: variantError } = await db.from("product_variants").insert(variantRows(siteId, id, action.product.variants));
    if (variantError) {
      await db.from("products").delete().eq("id", id).eq("site_id", siteId);
      if (createdCategory) await db.from("product_categories").delete().eq("id", createdCategory);
      return { ok: false, error: variantError.message };
    }
  }
  // Products are only visible with the shop on, so adding one switches it on.
  await ensureShopEnabled(db, siteId, "products");
  return { ok: true, key: id, undo: { kind: "product", id, categoryId: createdCategory } };
}

async function applyUpdateProduct(db: Db, siteId: string, action: Extract<AssistantAction, { type: "update_product" }>): Promise<ApplyResult> {
  const { data: row, error } = await db.from("products").select("*").eq("id", action.productId).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: false, error: "That product no longer exists." };

  let currentCategory: string | null = null;
  if (row.category_id) {
    const c = await db.from("product_categories").select("name").eq("id", row.category_id as string).maybeSingle();
    currentCategory = (c.data as { name: string } | null)?.name ?? null;
  }
  if (!productMatches(row as Record<string, unknown>, action.before, currentCategory)) return { ok: false, error: PRODUCT_STALE };

  let categoryId: string | null | undefined;
  let createdCategory: string | null = null;
  if (action.after.category !== undefined) {
    if (action.after.category) {
      const c = await resolveCategory(db, siteId, action.after.category);
      categoryId = c.id;
      if (c.created) createdCategory = c.id;
    } else categoryId = null;
  }

  const next = fieldsToColumns(action.after, categoryId);
  const prev: Record<string, unknown> = {};
  for (const k of Object.keys(next)) prev[k] = (row as Record<string, unknown>)[k] ?? null;
  const { data, error: updateError } = await db.from("products").update(next).eq("id", action.productId).eq("site_id", siteId).select("id");
  if (updateError || !data?.length) {
    if (createdCategory) await db.from("product_categories").delete().eq("id", createdCategory);
    return { ok: false, error: updateError?.message ?? "Product could not be updated." };
  }
  return { ok: true, key: action.productId, undo: { kind: "product_update", id: action.productId, prev, next, categoryId: createdCategory } };
}

async function applySetStock(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_stock" }>): Promise<ApplyResult> {
  const done: Array<{ variantId: string; created: boolean; before: number | null; after: number | null }> = [];

  const rollback = async () => {
    for (const d of done.reverse()) {
      if (d.created) await db.from("product_variants").delete().eq("id", d.variantId).eq("site_id", siteId);
      else await db.from("product_variants").update({ stock: d.before }).eq("id", d.variantId).eq("site_id", siteId);
    }
  };

  for (const c of action.changes) {
    if (c.variantId === null) {
      const have = await db.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", action.productId).eq("site_id", siteId);
      if (have.error) { await rollback(); return { ok: false, error: have.error.message }; }
      if ((have.count ?? 0) > 0) { await rollback(); return { ok: false, error: PRODUCT_STALE }; }
      const ins = await db
        .from("product_variants")
        .insert({ product_id: action.productId, site_id: siteId, options: { ...STANDARD_VARIANT }, price_kobo: null, stock: c.after, sku: null, position: 0 })
        .select("id")
        .single();
      if (ins.error) { await rollback(); return { ok: false, error: ins.error.message }; }
      done.push({ variantId: ins.data.id as string, created: true, before: null, after: c.after });
    } else {
      const { data: v, error } = await db.from("product_variants").select("stock").eq("id", c.variantId).eq("site_id", siteId).maybeSingle();
      if (error) { await rollback(); return { ok: false, error: error.message }; }
      if (!v) { await rollback(); return { ok: false, error: "That option no longer exists." }; }
      const current = (v as { stock: number | null }).stock;
      if ((current === null ? null : Number(current)) !== c.before) { await rollback(); return { ok: false, error: PRODUCT_STALE }; }
      const upd = await db.from("product_variants").update({ stock: c.after }).eq("id", c.variantId).eq("site_id", siteId).select("id");
      if (upd.error || !upd.data?.length) { await rollback(); return { ok: false, error: upd.error?.message ?? "Stock could not be updated." }; }
      done.push({ variantId: c.variantId, created: false, before: c.before, after: c.after });
    }
  }
  return { ok: true, key: action.productId, undo: { kind: "stock", changes: done } };
}

const PRICES_HALF_DONE = "Some prices changed and some did not. Check them on your dashboard before you try again.";

/** The stored price (and "was" price) of every row in `groups` that still exists. */
async function readPrices(db: Db, siteId: string, groups: PriceGroup[]): Promise<{ error: string } | { rows: Map<string, { price: number | null; was: number | null }> }> {
  const rows = new Map<string, { price: number | null; was: number | null }>();
  const num = (v: unknown) => (v == null ? null : Number(v));
  const error = await inBatches(groups, async (g) => {
    const { data, error } = await db.from(g.table).select(g.table === "products" ? "id, price_kobo, compare_at_kobo" : "id, price_kobo").eq("site_id", siteId).in("id", g.ids);
    for (const r of (data ?? []) as unknown as Array<Record<string, unknown>>) rows.set(String(r.id), { price: num(r.price_kobo), was: num(r.compare_at_kobo) });
    return error?.message ?? null;
  });
  return error ? { error } : { rows };
}

/** Runs `work` over the groups, a few at a time, and stops at the first error. */
async function inBatches(groups: PriceGroup[], work: (g: PriceGroup) => Promise<string | null>): Promise<string | null> {
  for (let i = 0; i < groups.length; i += 8) {
    const failed = (await Promise.all(groups.slice(i, i + 8).map(work))).find((e) => e !== null);
    if (failed) return failed;
  }
  return null;
}

/**
 * Moves every group to its new price, or back. Each write only touches rows still at the price it expects,
 * so an edit made meanwhile is never overwritten; if any row is missed, everything already moved is put back.
 */
async function movePrices(db: Db, siteId: string, groups: PriceGroup[], back: boolean, stale: string): Promise<string | null> {
  const moved: PriceGroup[] = [];
  const write = async (g: PriceGroup, toBefore: boolean) => {
    const patch: Record<string, unknown> = { price_kobo: toBefore ? g.before : g.after };
    if (g.clearedWas !== null) patch.compare_at_kobo = toBefore ? g.clearedWas : null;
    const from = toBefore ? g.after : g.before;
    const change = db.from(g.table).update(patch).eq("site_id", siteId);
    return (from === null ? change.is("price_kobo", null) : change.eq("price_kobo", from)).in("id", g.ids).select("id");
  };
  const failed = await inBatches(groups, async (g) => {
    const { data, error } = await write(g, back);
    const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
    if (ids.length) moved.push({ ...g, ids });
    return error?.message ?? (ids.length === g.ids.length ? null : stale);
  });
  if (!failed) return null;
  const notRestored = await inBatches(moved, async (g) => {
    const { data, error } = await write(g, !back);
    return error || data?.length !== g.ids.length ? PRICES_HALF_DONE : null;
  });
  return notRestored ?? failed;
}

async function applyAdjustPrices(db: Db, siteId: string, action: Extract<AssistantAction, { type: "adjust_prices" }>, opts: ApplyOptions): Promise<ApplyResult> {
  const groups = priceGroups(action, opts.roundTo ?? action.roundTo);
  const now = await readPrices(db, siteId, groups);
  if ("error" in now) return { ok: false, error: now.error };
  const same = action.lines.every((l) => {
    const row = now.rows.get(l.id);
    return row && row.price === l.before && row.was === l.was;
  });
  if (!same) return { ok: false, error: PRICES_STALE };
  const failed = await movePrices(db, siteId, groups, false, PRICES_STALE);
  return failed ? { ok: false, error: failed } : { ok: true, key: "prices", undo: { kind: "prices", groups } };
}

async function applyBlogPost(db: Db, siteId: string, action: Extract<AssistantAction, { type: "add_blog_post" }>): Promise<ApplyResult> {
  const { post } = action;
  // Another post may have taken the address since the suggestion.
  const existing = await db.from("blog_posts").select("slug").eq("site_id", siteId);
  if (existing.error) return { ok: false, error: existing.error.message };
  const slugs = (existing.data ?? []).map((r) => (r as { slug: string }).slug);
  const slug = slugs.includes(post.slug) ? uniquePostSlug(post.title, slugs) : post.slug;
  const { data, error } = await db
    .from("blog_posts")
    .insert({
      site_id: siteId,
      slug,
      title: post.title,
      excerpt: post.excerpt,
      body: post.body,
      tags: post.tags,
      status: post.publish ? "published" : "draft",
      published_at: post.publish ? new Date().toISOString() : null,
      seo_title: post.seoTitle,
      seo_description: post.seoDescription,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: (error as { code?: string }).code === "23505" ? "Another post already uses this web address. Ask me again." : error.message };
  const id = data.id as string;
  return { ok: true, key: id, undo: { kind: "blog_post", id, title: post.title, body: post.body, published: post.publish } };
}

const LIST_STALE = "Your list changed after I suggested this, so I left it as it is. Ask me again for a fresh suggestion.";

async function applyAddItems(db: Db, siteId: string, action: Extract<AssistantAction, { type: "add_items" }>, opts: ApplyOptions): Promise<ApplyResult> {
  const { data, error } = await db.from("business_items").select("name, position, active, data").eq("site_id", siteId).eq("kind", action.kind);
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as Array<{ name: string; position: number; active: boolean; data: Record<string, unknown> }>;
  const slot = (i: { name: string; data: Record<string, unknown> }) =>
    [i.name.trim().toLowerCase(), ...(action.kind === "timetable_slot" ? [i.data.day, i.data.start] : [])].join("|");
  const have = new Set(rows.map(slot));
  if (action.items.some((i) => have.has(slot(i)))) return { ok: false, error: LIST_STALE };
  // The page's own items only need bringing along while the list shows nothing.
  const names = new Set([...rows, ...action.items].map((i) => i.name.trim().toLowerCase()));
  const keep = opts.keepCurrent === false || rows.some((r) => r.active) ? [] : action.keep.filter((i) => !names.has(i.name.trim().toLowerCase()));
  const first = rows.reduce((n, r) => Math.max(n, Number(r.position) || 0), -1) + 1;
  const all: BusinessItemInput[] = [...keep, ...action.items];
  const made = await db.from("business_items").insert(all.map((i, n) => ({ site_id: siteId, kind: action.kind, position: first + n, ...i }))).select("id");
  if (made.error) return { ok: false, error: made.error.message };
  return { ok: true, key: action.kind, undo: { kind: "new_items", ids: ((made.data ?? []) as Array<{ id: string }>).map((r) => r.id) } };
}

type ItemRow = { name: string; price_kobo: number | string | null; active: boolean; data: Record<string, unknown> | null };
const kobo = (v: number | string | null) => (v == null ? null : Number(v));

/** True when the stored item still holds every one of these values. */
function itemIs(row: ItemRow, f: ItemFields): boolean {
  if (f.name !== undefined && row.name !== f.name) return false;
  if (f.priceKobo !== undefined && kobo(row.price_kobo) !== f.priceKobo) return false;
  if (f.active !== undefined && row.active !== f.active) return false;
  return Object.entries(f.data ?? {}).every(([k, v]) => same(row.data?.[k] ?? null, v));
}

/** Moves one item from `from` to `to`, only if it still holds `from`. */
async function writeItem(db: Db, siteId: string, id: string, from: ItemFields, to: ItemFields, stale: string): Promise<string | null> {
  const { data, error } = await db.from("business_items").select("name, price_kobo, active, data").eq("id", id).eq("site_id", siteId).maybeSingle();
  if (error) return error.message;
  if (!data) return "That one is no longer in your list.";
  const row = data as unknown as ItemRow;
  if (!itemIs(row, from)) return stale;
  const patch: Record<string, unknown> = {};
  if (to.name !== undefined) patch.name = to.name;
  if (to.priceKobo !== undefined) patch.price_kobo = to.priceKobo;
  if (to.active !== undefined) patch.active = to.active;
  if (to.data) {
    // A field with nothing in it is left out of the row, as the list manager does.
    patch.data = Object.fromEntries(Object.entries({ ...row.data, ...to.data }).filter(([, v]) => v !== null));
  }
  const saved = await db.from("business_items").update(patch).eq("id", id).eq("site_id", siteId).select("id");
  return saved.error?.message ?? (saved.data?.length ? null : stale);
}

async function applyUpdateItem(db: Db, siteId: string, action: Extract<AssistantAction, { type: "update_item" }>): Promise<ApplyResult> {
  const failed = await writeItem(db, siteId, action.itemId, action.before, action.after, LIST_STALE);
  return failed ? { ok: false, error: failed } : { ok: true, key: action.itemId, undo: { kind: "item_update", id: action.itemId, before: action.before, after: action.after } };
}

async function applyRemoveItems(db: Db, siteId: string, action: Extract<AssistantAction, { type: "remove_items" }>): Promise<ApplyResult> {
  const ids = action.items.map((i) => i.id);
  const { data, error } = await db.from("business_items").select("id, site_id, kind, position, name, price_kobo, data, active").eq("site_id", siteId).in("id", ids);
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as unknown as Array<ItemRow & { id: string }>;
  const unchanged = action.items.every((i) => rows.some((r) => r.id === i.id && itemIs(r, { name: i.name, priceKobo: i.priceKobo })));
  if (!unchanged) return { ok: false, error: LIST_STALE };
  const gone = await db.from("business_items").delete().eq("site_id", siteId).in("id", ids);
  if (gone.error) return { ok: false, error: gone.error.message };
  return { ok: true, key: ids[0]!, undo: { kind: "removed_items", rows } };
}

const PRODUCTS_STALE = "Your products changed after I suggested this, so I left them as they are. Ask me again for a fresh suggestion.";

async function applyRemoveProducts(db: Db, siteId: string, action: Extract<AssistantAction, { type: "remove_products" }>): Promise<ApplyResult> {
  const gone = action.products.map((p) => p.id);
  const [products, variants] = await Promise.all([
    db.from("products").select("*").eq("site_id", siteId).in("id", gone),
    db.from("product_variants").select("*").eq("site_id", siteId).in("product_id", gone),
  ]);
  if (products.error || variants.error) return { ok: false, error: (products.error ?? variants.error)!.message };
  const rows = (products.data ?? []) as Record<string, unknown>[];
  if (!action.products.every((p) => rows.some((r) => r.id === p.id && r.name === p.name && Number(r.price_kobo) === p.priceKobo))) return { ok: false, error: PRODUCTS_STALE };
  // Their options go with them; past orders keep the name and price they were sold at.
  const { error } = await db.from("products").delete().eq("site_id", siteId).in("id", gone);
  if (error) return { ok: false, error: error.message };
  return { ok: true, key: gone[0]!, undo: { kind: "removed_products", products: rows, variants: (variants.data ?? []) as Record<string, unknown>[] } };
}

async function undoRemovedProducts(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "removed_products" }>): Promise<UndoResult> {
  const back = await db.from("products").insert(undo.products.map((r) => ({ ...r, site_id: siteId })));
  if (back.error) return undone((back.error as { code?: string }).code === "23505" ? "Those are already back in your shop." : back.error.message);
  if (!undo.variants.length) return { ok: true };
  const options = await db.from("product_variants").insert(undo.variants.map((r) => ({ ...r, site_id: siteId })));
  return undone(options.error ? "The products are back, but their options could not be restored. Check them on your Products page." : null);
}

/** Writes each product's place, twenty at a time; only the ones that move. */
async function writePositions(db: Db, siteId: string, moves: Array<{ id: string; position: number }>): Promise<string | null> {
  for (let i = 0; i < moves.length; i += 20) {
    const saved = await Promise.all(moves.slice(i, i + 20).map((m) => db.from("products").update({ position: m.position }).eq("id", m.id).eq("site_id", siteId)));
    const failed = saved.find((r) => r.error);
    if (failed) return failed.error!.message;
  }
  return null;
}

async function readPositions(db: Db, siteId: string): Promise<Array<{ id: string; position: number }> | string> {
  const { data, error } = await db.from("products").select("id, position").eq("site_id", siteId).order("position").limit(1000);
  return error ? error.message : ((data ?? []) as Array<{ id: string; position: number | string }>).map((r) => ({ id: r.id, position: Number(r.position) }));
}

const inPlace = (now: Array<{ id: string; position: number }>, order: string[]) => now.length === order.length && now.every((r) => order[r.position] === r.id);

async function applyReorderProducts(db: Db, siteId: string, action: Extract<AssistantAction, { type: "reorder_products" }>): Promise<ApplyResult> {
  const now = await readPositions(db, siteId);
  if (typeof now === "string") return { ok: false, error: now };
  const after = action.products.map((p) => p.id);
  const have = new Set(now.map((r) => r.id));
  if (have.size !== after.length || !after.every((id) => have.has(id))) return { ok: false, error: PRODUCTS_STALE };
  if (inPlace(now, after)) return { ok: false, error: "Your products are already in that order." };
  const was = new Map(now.map((r) => [r.id, r.position]));
  const failed = await writePositions(db, siteId, after.map((id, position) => ({ id, position })).filter((m) => was.get(m.id) !== m.position));
  return failed ? { ok: false, error: failed } : { ok: true, key: after[0]!, undo: { kind: "product_order", before: now, after } };
}

async function undoProductOrder(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "product_order" }>): Promise<UndoResult> {
  const now = await readPositions(db, siteId);
  if (typeof now === "string") return undone(now);
  if (!inPlace(now, undo.after)) return undone("Your products changed again after this, so I left their order alone. Move them on your Products page instead.");
  return undone(await writePositions(db, siteId, undo.before.filter((b) => undo.after[b.position] !== b.id)));
}

async function applyOrdersDone(db: Db, siteId: string, action: Extract<AssistantAction, { type: "mark_orders_done" }>): Promise<ApplyResult> {
  // Only orders still paid and with no refund on the way; one finished or refunded meanwhile is left as it is.
  const { data, error } = await db.from("orders").update({ status: "fulfilled" }).eq("site_id", siteId).in("id", action.orders.map((o) => o.id)).eq("status", "paid").is("refund_reference", null).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: action.orders.length === 1 ? "That order was already finished, cancelled or refunded." : "Those orders were already finished, cancelled or refunded." };
  return { ok: true, key: (data[0] as { id: string }).id, undo: null };
}

async function writeMenuOrder(db: Db, siteId: string, from: string[] | null, to: string[] | null, stale: string): Promise<string | null> {
  const { data, error } = await db.from("sites").select("nav_order").eq("id", siteId).maybeSingle();
  if (error) return error.message;
  if (!data || !same((data as { nav_order: string[] | null }).nav_order ?? null, from)) return stale;
  const saved = await db.from("sites").update({ nav_order: to }).eq("id", siteId).select("id");
  return saved.error?.message ?? (saved.data?.length ? null : stale);
}

async function applyMenuOrder(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_menu_order" }>): Promise<ApplyResult> {
  const after = action.after.map((m) => m.key);
  const failed = await writeMenuOrder(db, siteId, action.before, after, "Your menu changed after I suggested this. Ask me again for a fresh suggestion.");
  return failed ? { ok: false, error: failed } : { ok: true, key: "menu-order", undo: { kind: "menu_order", before: action.before, after } };
}

async function applyProductPhotos(db: Db, siteId: string, action: Extract<AssistantAction, { type: "add_product_photos" }>): Promise<ApplyResult> {
  const { data, error } = await db.from("products").select("images").eq("id", action.productId).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "That product no longer exists." };
  const now = Array.isArray(data.images) ? (data.images as Array<{ url: string }>) : [];
  const prefix = attachmentUrlPrefix(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", siteId);
  if (action.photos.some((p) => !p.url.startsWith(prefix))) return { ok: false, error: "That photo is no longer available. Attach it again." };
  const added = action.photos.filter((p) => !now.some((x) => x.url === p.url));
  if (!added.length) return { ok: false, error: "That product already has this photo." };
  if (now.length + added.length > 10) return { ok: false, error: "A product can have 10 photos. Remove some on your products page first." };
  const saved = await db.from("products").update({ images: action.first ? [...added, ...now] : [...now, ...added] }).eq("id", action.productId).eq("site_id", siteId).select("id");
  if (saved.error || !saved.data?.length) return { ok: false, error: saved.error?.message ?? "The photos could not be added." };
  return { ok: true, key: action.productId, undo: { kind: "product_photos", id: action.productId, urls: added.map((p) => p.url) } };
}

const SETTINGS_COLUMNS = "enabled, delivery_fee_kobo, delivery_zones, pickup_enabled, pickup_note";

async function writeSettings(db: Db, siteId: string, from: Partial<ShopSettings>, to: Partial<ShopSettings>, stale: string): Promise<string | null> {
  const { data, error } = await db.from("shop_settings").select(SETTINGS_COLUMNS).eq("site_id", siteId).maybeSingle();
  if (error) return error.message;
  const now = settingsFromRow(data as Record<string, unknown> | null);
  if (!now || !(Object.keys(from) as Array<keyof ShopSettings>).every((k) => same(now[k], from[k]))) return stale;
  const row = settingsToRow(to);
  const saved = data
    ? await db.from("shop_settings").update(row).eq("site_id", siteId)
    : await db.from("shop_settings").insert({ site_id: siteId, enabled: false, ...row });
  return saved.error?.message ?? null;
}

async function applyShopSettings(db: Db, siteId: string, action: Extract<AssistantAction, { type: "update_shop_settings" }>): Promise<ApplyResult> {
  const failed = await writeSettings(db, siteId, action.before, action.after, "Your delivery settings changed after I suggested this. Ask me again for a fresh suggestion.");
  return failed ? { ok: false, error: failed } : { ok: true, key: "shop_settings", undo: { kind: "shop_settings", before: action.before, after: action.after } };
}

const COLORS_STALE = "Your colours were changed since, so I left them alone. Ask me again for a fresh suggestion.";

/** Colours with a client allowed to write them (the server's). Everything saved is checked here first. */
export async function writeColors(db: Db, siteId: string, templateKey: string, before: ThemeSemanticColors | null, after: ThemeSemanticColors | null): Promise<string | null> {
  const next = after === null ? null : cleanPalette(templateKey, after);
  if (after !== null && !next) return "Those colours could not be used. Ask me again.";
  const [site, profile] = await Promise.all([
    db.from("sites").select("template_key").eq("id", siteId).maybeSingle(),
    db.from("business_profiles").select("theme_colors").eq("site_id", siteId).maybeSingle(),
  ]);
  if (site.error || profile.error) return (site.error ?? profile.error)!.message;
  if (!profile.data) return "Your business details could not be found.";
  if (site.data?.template_key !== templateKey) return "Your website's design changed since, so these colours no longer fit. Ask me again.";
  const saved = profile.data.theme_colors && typeof profile.data.theme_colors === "object" && !Array.isArray(profile.data.theme_colors) ? (profile.data.theme_colors as Record<string, unknown>) : {};
  if (!samePalette(cleanPalette(templateKey, saved[templateKey]), before)) return COLORS_STALE;
  const { [templateKey]: _old, ...others } = saved;
  void _old;
  const theme = next ? { ...others, [templateKey]: next } : others;
  const { error } = await db.from("business_profiles").update({ theme_colors: Object.keys(theme).length ? theme : null }).eq("site_id", siteId);
  return error?.message ?? null;
}

async function applyColors(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_colors" }>, opts: ApplyOptions): Promise<ApplyResult> {
  const save: SaveColors = opts.saveColors ?? ((...a) => writeColors(db, ...a));
  const failed = await save(siteId, action.templateKey, action.before, action.after);
  return failed ? { ok: false, error: failed } : { ok: true, key: "colors", undo: { kind: "colors", templateKey: action.templateKey, before: action.before, after: action.after } };
}

async function writeLogo(db: Db, siteId: string, from: string | null, to: string | null, stale: string): Promise<string | null> {
  const change = db.from("business_profiles").update({ logo_asset_id: to }).eq("site_id", siteId);
  const { data, error } = await (from === null ? change.is("logo_asset_id", null) : change.eq("logo_asset_id", from)).select("site_id");
  return error?.message ?? (data?.length ? null : stale);
}

async function applyLogo(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_logo" }>): Promise<ApplyResult> {
  let assetId: string | null = null;
  if (action.photo) {
    const prefix = attachmentUrlPrefix(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", siteId);
    if (!action.photo.url.startsWith(prefix)) return { ok: false, error: "That picture is no longer available. Attach it again." };
    const path = `${attachmentFolder(siteId)}${action.photo.url.slice(prefix.length)}`;
    const known = await db.from("assets").select("id").eq("site_id", siteId).eq("path", path).limit(1).maybeSingle();
    if (known.error) return { ok: false, error: known.error.message };
    assetId = (known.data as { id: string } | null)?.id ?? null;
    if (!assetId) {
      const mime = /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg";
      const made = await db.from("assets").insert({ site_id: siteId, path, mime_type: mime, meta: { kind: "assistant" } }).select("id").single();
      if (made.error) return { ok: false, error: made.error.message };
      assetId = made.data.id as string;
    }
  }
  const failed = await writeLogo(db, siteId, action.beforeAssetId, assetId, "Your logo changed after I suggested this. Ask me again for a fresh suggestion.");
  return failed ? { ok: false, error: failed } : { ok: true, key: "logo", undo: { kind: "logo", before: action.beforeAssetId, after: assetId } };
}

const EMPTY_PAGE: PageData = { seo: { title: "", description: "" }, sections: [] };

/** Publishes a page with its saved edits, or takes it down. Shared content follows to the other pages, as in the editor. */
async function applyPageStatus(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_page_status" }>): Promise<ApplyResult> {
  const table = tableFor(action.pageKind);
  const { page, error, all } = await readPage(db, siteId, table, { key: action.page });
  if (error) return { ok: false, error };
  if (!page) return { ok: false, error: "That page no longer exists." };
  if (action.publish && page.status === "published" && !page.draft) return { ok: false, error: "That page is already live." };
  if (!action.publish && page.status !== "published") return { ok: false, error: "That page is not live any more, so there is nothing to take down." };
  const stamp = await db.from(table).select("published_at").eq("id", page.id).eq("site_id", siteId).maybeSingle();
  if (stamp.error) return { ok: false, error: stamp.error.message };
  const valid = validatePageData(page.data);
  if (action.publish && !valid.ok) return { ok: false, error: valid.error ?? "Invalid page." };
  const patch = action.publish ? { status: "published", data: page.data, published_at: new Date().toISOString() } : { status: "draft", published_at: null };
  const { data, error: writeError } = await db.from(table).update(patch).eq("id", page.id).eq("site_id", siteId).eq("updated_at", page.revision).select("id");
  if (writeError) return { ok: false, error: writeError.message };
  if (!data?.length) return { ok: false, error: STALE };
  const shown = { before: page.status === "published" ? liveData(page, all) : page.shown, after: page.shown };
  if (action.publish) {
    const carried = await carryToOtherPages(db, siteId, page.id, { draft: { before: page.shown, after: page.shown }, live: shown });
    if (carried.failed.length) console.error("Shared content was not updated on:", carried.failed.join(", "));
  }
  return {
    ok: true, key: action.page,
    undo: {
      kind: "page_status", table, id: page.id, publish: action.publish, prevStatus: page.status, prevLive: page.live, prevDraft: page.draft,
      written: action.publish ? page.data : page.live, shown, publishedAt: (stamp.data as { published_at: string | null } | null)?.published_at ?? null,
    },
  };
}

const POST_COLUMNS: Record<keyof PostContent, string> = {
  title: "title", excerpt: "excerpt", body: "body", tags: "tags", seoTitle: "seo_title", seoDescription: "seo_description", cover: "cover_url", coverAlt: "cover_alt",
};

/** A blog_posts row as the assistant reads it. */
export function postFromRow(row: Record<string, unknown>): PostContent {
  const text = (k: keyof PostContent) => (typeof row[POST_COLUMNS[k]] === "string" ? (row[POST_COLUMNS[k]] as string) : "");
  return {
    title: text("title"), excerpt: text("excerpt"), body: text("body"), tags: Array.isArray(row.tags) ? row.tags.filter((t): t is string => typeof t === "string") : [],
    seoTitle: text("seoTitle"), seoDescription: text("seoDescription"), cover: text("cover"), coverAlt: text("coverAlt"),
  };
}
export const POST_SELECT = Object.values(POST_COLUMNS).join(", ");

async function writePost(db: Db, siteId: string, id: string, from: Partial<PostContent>, to: Partial<PostContent>, stale: string): Promise<string | null> {
  const { data, error } = await db.from("blog_posts").select(POST_SELECT).eq("id", id).eq("site_id", siteId).maybeSingle();
  if (error) return error.message;
  if (!data) return "That post no longer exists.";
  const now = postFromRow(data as unknown as Record<string, unknown>);
  if (!(Object.keys(from) as Array<keyof PostContent>).every((k) => same(now[k], from[k]))) return stale;
  const patch = Object.fromEntries((Object.entries(to) as Array<[keyof PostContent, unknown]>).map(([k, v]) => [POST_COLUMNS[k], k === "cover" && v === "" ? null : v]));
  const saved = await db.from("blog_posts").update(patch).eq("id", id).eq("site_id", siteId).select("id");
  return saved.error?.message ?? (saved.data?.length ? null : stale);
}

async function applyPostUpdate(db: Db, siteId: string, action: Extract<AssistantAction, { type: "update_blog_post" }>): Promise<ApplyResult> {
  if (action.after.cover && !action.after.cover.startsWith(attachmentUrlPrefix(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", siteId))) {
    return { ok: false, error: "That photo is no longer available. Attach it again." };
  }
  const failed = await writePost(db, siteId, action.postId, action.before, action.after, "This post changed after I suggested the edit, so I didn't overwrite it. Ask me again for a fresh suggestion.");
  return failed ? { ok: false, error: failed } : { ok: true, key: action.postId, undo: { kind: "post_update", id: action.postId, before: action.before, after: action.after } };
}

async function applyPostStatus(db: Db, siteId: string, action: Extract<AssistantAction, { type: "set_post_status" }>): Promise<ApplyResult> {
  const { data, error } = await db.from("blog_posts").select("status, published_at").eq("id", action.postId).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "That post no longer exists." };
  const row = data as { status: string; published_at: string | null };
  if ((row.status === "published") === action.publish) return { ok: false, error: action.publish ? "That post is already live." : "That post is not live any more." };
  const patch = action.publish ? { status: "published", published_at: new Date().toISOString() } : { status: "draft" };
  const saved = await db.from("blog_posts").update(patch).eq("id", action.postId).eq("site_id", siteId).eq("status", row.status).select("id");
  if (saved.error || !saved.data?.length) return { ok: false, error: saved.error?.message ?? "The post could not be changed. Try again." };
  return { ok: true, key: action.postId, undo: { kind: "post_status", id: action.postId, publish: action.publish, publishedAt: row.published_at } };
}

async function applyAddPage(db: Db, siteId: string, action: Extract<AssistantAction, { type: "add_page" }>): Promise<ApplyResult> {
  const valid = validatePageData(action.data);
  if (!valid.ok) return { ok: false, error: valid.error ?? "Invalid page." };
  let created;
  try {
    created = await insertDraftPage(db, siteId, action.key, action.data);
  } catch {
    // The key may have been taken since the suggestion; pick the next free one and retry once.
    const { data: rows, error } = await db.from("extra_pages").select("key").eq("site_id", siteId);
    if (error) return { ok: false, error: error.message };
    const keys = (rows ?? []).map((p) => (p as { key: string }).key);
    created = await insertDraftPage(db, siteId, uniquePageKey(action.key, keys), action.data);
  }
  return { ok: true, key: created.key, undo: { kind: "new_page", id: created.id, written: action.data } };
}

async function insertDraftPage(db: Db, siteId: string, key: string, data: PageData): Promise<{ id: string; key: string }> {
  const { data: created, error } = await db.from("extra_pages").insert({ site_id: siteId, key, data, status: "draft" }).select("id, key").single();
  if (error) throw error;
  return created as { id: string; key: string };
}

type PageEdit = Extract<AssistantAction, { type: "edit_section" | "add_section" | "remove_section" | "move_section" | "set_photo" | "set_seo" }>;

type EditablePage = SitePage & {
  /** What the editor holds: the owner's saved, unpublished edits when there are any. */
  data: PageData;
  /** `data` as it is shown, with lists the page shares with the rest of the site filled in. */
  shown: PageData;
  hasDraft: boolean;
};

async function readPage(db: Db, siteId: string, table: PageTable, by: { id: string } | { key: string }): Promise<{ page: EditablePage | null; all: SitePage[]; error?: string }> {
  let all: SitePage[];
  try {
    all = await loadSitePages(db, siteId);
  } catch (e) {
    return { page: null, all: [], error: (e as { message?: string })?.message ?? "Your pages could not be read." };
  }
  const row = all.find((p) => p.table === table && ("id" in by ? p.id === by.id : p.key === by.key));
  if (!row) return { page: null, all };
  return { all, page: { ...row, data: row.draft ?? row.live, shown: editorData(row, all), hasDraft: Boolean(row.draft) } };
}

/**
 * Writes where the editor will read it back. With saved edits waiting, the change joins them; writing to the
 * page itself would leave it hidden behind them and lost at the next publish. The page's revision moves
 * either way, so an editor open elsewhere cannot save over this. Shared content then follows on other pages.
 */
async function writePage(db: Db, siteId: string, page: EditablePage, next: PageData, change: { before: PageData; after: PageData }): Promise<string | null> {
  const patch = page.hasDraft ? { updated_at: new Date().toISOString() } : { data: next };
  const { data, error } = await db.from(page.table).update(patch).eq("id", page.id).eq("site_id", siteId).eq("updated_at", page.revision).select("id");
  if (error) return error.message;
  if (!data?.length) return STALE;
  if (page.hasDraft) {
    const saved = await db.from(`${page.table}_drafts`).update({ data: next }).eq("page_id", page.id).select("page_id");
    if (saved.error) return saved.error.message;
    if (!saved.data?.length) return STALE;
  }
  const visible = page.status === "published" && !page.hasDraft;
  const carried = await carryToOtherPages(db, siteId, page.id, { draft: change, ...(visible ? { live: change } : {}) });
  if (carried.failed.length) console.error("Shared content was not updated on:", carried.failed.join(", "));
  return null;
}

async function applyPageEdit(db: Db, siteId: string, action: PageEdit, opts: ApplyOptions): Promise<ApplyResult> {
  const table = tableFor(action.pageKind);
  const { page, error } = await readPage(db, siteId, table, { key: action.page });
  if (error) return { ok: false, error };
  if (!page) return { ok: false, error: "That page no longer exists." };

  const current = page.shown;
  const sections = Array.isArray(current.sections) ? [...current.sections] : [];
  let next: PageData;

  if (action.type === "edit_section" || action.type === "remove_section" || action.type === "move_section") {
    const at = locate(sections, action.before, action.sectionIndex);
    if (at < 0 && action.type === "edit_section" && sections.some((s) => same(s, action.after))) {
      // The same change made on another page already reached this one.
      return { ok: true, key: action.page, undo: { kind: "page", table, id: page.id, prev: page.data, written: page.data } };
    }
    if (at < 0) return { ok: false, error: STALE };
    if (action.type === "edit_section") {
      sections[at] = action.after;
    } else if (action.type === "remove_section") {
      sections.splice(at, 1);
    } else {
      const [moved] = sections.splice(at, 1);
      sections.splice(Math.min(action.to, sections.length), 0, moved!);
    }
    next = { ...current, sections };
  } else if (action.type === "add_section") {
    sections.splice(Math.min(action.position, sections.length), 0, action.section);
    next = { ...current, sections };
  } else if (action.type === "set_photo") {
    // Only files the owner uploaded through the assistant, in this site's own folder.
    const prefix = attachmentUrlPrefix(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", siteId);
    if (!action.photo.url.startsWith(prefix)) return { ok: false, error: "That photo is no longer available. Attach it again." };
    const placed = placePhoto({ ...current, sections }, action, opts.photoSlot);
    if (!placed) return { ok: false, error: STALE };
    next = { ...placed, seo: current.seo ?? { title: "", description: "" } };
  } else {
    next = { ...current, seo: { ...(current.seo ?? {}), ...action.after } };
  }

  const valid = validatePageData(next);
  if (!valid.ok) return { ok: false, error: valid.error ?? "Invalid page." };

  const failed = await writePage(db, siteId, page, next, { before: current, after: next });
  if (failed) return { ok: false, error: failed };
  return { ok: true, key: action.page, undo: { kind: "page", table, id: page.id, prev: page.data, written: next, shown: current } };
}

type ActionType = AssistantAction["type"];
type Applier<K extends ActionType> = (db: Db, siteId: string, action: Extract<AssistantAction, { type: K }>, opts: ApplyOptions) => Promise<ApplyResult>;

/**
 * The applier for every proposal type (see agent/writeTools.ts for the validators). Typed over all
 * AssistantAction types, so a new write tool without an applier fails the type check.
 */
const APPLIERS: { [K in ActionType]: Applier<K> } = {
  edit_section: applyPageEdit,
  add_section: applyPageEdit,
  remove_section: applyPageEdit,
  move_section: applyPageEdit,
  set_photo: applyPageEdit,
  set_seo: applyPageEdit,
  update_profile: applyProfile,
  add_page: applyAddPage,
  add_blog_post: applyBlogPost,
  add_product: applyAddProduct,
  update_product: applyUpdateProduct,
  set_stock: applySetStock,
  adjust_prices: applyAdjustPrices,
  add_product_photos: applyProductPhotos,
  add_items: applyAddItems,
  update_item: applyUpdateItem,
  remove_items: applyRemoveItems,
  update_shop_settings: applyShopSettings,
  remove_products: applyRemoveProducts,
  reorder_products: applyReorderProducts,
  mark_orders_done: applyOrdersDone,
  set_menu_order: applyMenuOrder,
  set_colors: applyColors,
  set_logo: applyLogo,
  set_page_status: applyPageStatus,
  update_blog_post: applyPostUpdate,
  set_post_status: applyPostStatus,
};

export async function applyAssistantActionWith(db: Db, siteId: string, action: AssistantAction, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const apply = APPLIERS[action.type] as Applier<ActionType>;
  return apply(db, siteId, action as never, opts);
}

export type UndoOptions = Pick<ApplyOptions, "saveColors">;
type Undoer<K extends UndoRecord["kind"]> = (db: Db, siteId: string, undo: Extract<UndoRecord, { kind: K }>, opts: UndoOptions) => Promise<UndoResult>;

/** Reverses an applied proposal, but only if nobody has changed that content since. */
export async function undoAssistantActionWith(db: Db, siteId: string, undo: UndoRecord, opts: UndoOptions = {}): Promise<UndoResult> {
  const run = UNDOERS[undo.kind] as Undoer<UndoRecord["kind"]>;
  return run(db, siteId, undo as never, opts);
}

async function undoProfile(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "profile" }>): Promise<UndoResult> {
  const { data: row, error } = await db.from("business_profiles").select(PROFILE_COLUMNS).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  const current = profileFromRow(row as Record<string, unknown> | null);
  for (const [f, v] of Object.entries(undo.after)) {
    if ((current[f as keyof ProfileFields] ?? "") !== v) return { ok: false, error: UNDO_STALE };
  }
  const { error: updateError } = await db
    .from("business_profiles")
    .update(profileUpdatePayload(row as Record<string, unknown> | null, undo.before))
    .eq("site_id", siteId);
  return updateError ? { ok: false, error: updateError.message } : { ok: true };
}

/** Deletes a category the assistant created, once no product uses it any more. */
async function dropCreatedCategory(db: Db, siteId: string, categoryId: string | null) {
  if (!categoryId) return;
  const left = await db.from("products").select("id", { count: "exact", head: true }).eq("category_id", categoryId).eq("site_id", siteId);
  if (!left.error && (left.count ?? 0) === 0) await db.from("product_categories").delete().eq("id", categoryId).eq("site_id", siteId);
}

async function undoNewProduct(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "product" }>): Promise<UndoResult> {
  const { error } = await db.from("products").delete().eq("id", undo.id).eq("site_id", siteId);
  if (error) return { ok: false, error: error.message };
  await dropCreatedCategory(db, siteId, undo.categoryId);
  return { ok: true };
}

async function undoProductUpdate(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "product_update" }>): Promise<UndoResult> {
  const { data: row, error } = await db.from("products").select("*").eq("id", undo.id).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: false, error: "That product no longer exists." };
  for (const [k, v] of Object.entries(undo.next)) {
    const cur = (row as Record<string, unknown>)[k] ?? null;
    if (!same(typeof cur === "string" && /^\d+$/.test(cur) ? Number(cur) : cur, v ?? null)) return { ok: false, error: UNDO_STALE };
  }
  const { error: writeError } = await db.from("products").update(undo.prev).eq("id", undo.id).eq("site_id", siteId);
  if (writeError) return { ok: false, error: writeError.message };
  await dropCreatedCategory(db, siteId, undo.categoryId);
  return { ok: true };
}

async function undoBlogPost(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "blog_post" }>): Promise<UndoResult> {
  const { data: row, error } = await db.from("blog_posts").select("title, body, status").eq("id", undo.id).eq("site_id", siteId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!row) return { ok: true };
  const r = row as { title: string; body: string; status: string };
  if (r.title !== undo.title || r.body !== undo.body) return { ok: false, error: UNDO_STALE };
  if (!undo.published && r.status === "published") {
    return { ok: false, error: "This post has been published since, so I won't delete it. Unpublish it from the blog first." };
  }
  const { error: deleteError } = await db.from("blog_posts").delete().eq("id", undo.id).eq("site_id", siteId);
  return deleteError ? { ok: false, error: deleteError.message } : { ok: true };
}

async function undoStock(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "stock" }>): Promise<UndoResult> {
  for (const c of [...undo.changes].reverse()) {
    const { data: v, error } = await db.from("product_variants").select("stock").eq("id", c.variantId).eq("site_id", siteId).maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!v) continue;
    const cur = (v as { stock: number | null }).stock;
    if ((cur === null ? null : Number(cur)) !== c.after) return { ok: false, error: UNDO_STALE };
    const w = c.created
      ? await db.from("product_variants").delete().eq("id", c.variantId).eq("site_id", siteId)
      : await db.from("product_variants").update({ stock: c.before }).eq("id", c.variantId).eq("site_id", siteId);
    if (w.error) return { ok: false, error: w.error.message };
  }
  return { ok: true };
}

async function undoPrices(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "prices" }>): Promise<UndoResult> {
  const now = await readPrices(db, siteId, undo.groups);
  if ("error" in now) return { ok: false, error: now.error };
  // A product deleted since has no price to put back.
  const groups = undo.groups.map((g) => ({ ...g, ids: g.ids.filter((id) => now.rows.has(id)) })).filter((g) => g.ids.length);
  const untouched = groups.every((g) => g.ids.every((id) => {
    const row = now.rows.get(id)!;
    return row.price === g.after && (g.clearedWas === null || row.was === null);
  }));
  const failed = untouched ? await movePrices(db, siteId, groups, true, PRICES_UNDO_STALE) : PRICES_UNDO_STALE;
  return failed ? { ok: false, error: failed } : { ok: true };
}

async function undoPage(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "page" | "new_page" }>): Promise<UndoResult> {
  const table = undo.kind === "new_page" ? "extra_pages" : undo.table;
  const { page: row, error } = await readPage(db, siteId, table, { id: undo.id });
  if (error) return { ok: false, error };
  if (!row) return undo.kind === "new_page" ? { ok: true } : { ok: false, error: "That page no longer exists." };
  if (!same(row.data, undo.written)) return { ok: false, error: UNDO_STALE };
  if (undo.kind === "new_page" && row.status === "published") {
    return { ok: false, error: "This page has been published since, so I won't delete it. Unpublish it from the editor first." };
  }

  if (undo.kind === "page") {
    const failed = await writePage(db, siteId, row, undo.prev, { before: undo.written, after: undo.shown ?? undo.prev });
    return failed ? { ok: false, error: failed === STALE ? UNDO_STALE : failed } : { ok: true };
  }
  const { error: writeError } = await db.from("extra_pages").delete().eq("id", undo.id).eq("site_id", siteId);
  return writeError ? { ok: false, error: writeError.message } : { ok: true };
}

const undone = (failed: string | null): UndoResult => (failed ? { ok: false, error: failed } : { ok: true });

async function undoNewItems(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "new_items" }>): Promise<UndoResult> {
  const { error } = await db.from("business_items").delete().eq("site_id", siteId).in("id", undo.ids);
  return undone(error?.message ?? null);
}

async function undoRemovedItems(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "removed_items" }>): Promise<UndoResult> {
  const { error } = await db.from("business_items").insert(undo.rows.map((r) => ({ ...r, site_id: siteId })));
  return undone((error as { code?: string } | null)?.code === "23505" ? "Those are already back in your list." : (error?.message ?? null));
}

async function undoProductPhotos(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "product_photos" }>): Promise<UndoResult> {
  const { data, error } = await db.from("products").select("images").eq("id", undo.id).eq("site_id", siteId).maybeSingle();
  if (error) return undone(error.message);
  if (!data) return { ok: true };
  const images = (Array.isArray(data.images) ? (data.images as Array<{ url: string }>) : []).filter((i) => !undo.urls.includes(i.url));
  const saved = await db.from("products").update({ images }).eq("id", undo.id).eq("site_id", siteId);
  return undone(saved.error?.message ?? null);
}

async function undoShopSettings(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "shop_settings" }>): Promise<UndoResult> {
  const failed = await writeSettings(db, siteId, undo.after, undo.before, "Your delivery settings were changed again after this, so I left them alone. Change them in your shop settings instead.");
  return undone(failed);
}

async function undoColors(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "colors" }>, opts: UndoOptions): Promise<UndoResult> {
  const save: SaveColors = opts.saveColors ?? ((...a) => writeColors(db, ...a));
  return undone(await save(siteId, undo.templateKey, undo.after, undo.before));
}

async function undoPageStatus(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "page_status" }>): Promise<UndoResult> {
  const { page, error } = await readPage(db, siteId, undo.table, { id: undo.id });
  if (error) return undone(error);
  if (!page) return undone("That page no longer exists.");
  const untouched = (page.status === "published") === undo.publish && same(page.live, undo.written) && (undo.publish ? !page.draft : same(page.draft, undo.prevDraft));
  if (!untouched) return undone(UNDO_STALE);
  // A page that is live again gets its first publishing date back; that also clears saved edits, so they are put back after.
  const patch = undo.prevStatus === "published" ? { status: "published", data: undo.prevLive, published_at: undo.publishedAt } : { status: "draft", data: undo.prevLive, published_at: null };
  const saved = await db.from(undo.table).update(patch).eq("id", undo.id).eq("site_id", siteId).eq("updated_at", page.revision).select("id");
  if (saved.error || !saved.data?.length) return undone(saved.error?.message ?? UNDO_STALE);
  if (undo.prevDraft) {
    const draft = await db.from(`${undo.table}_drafts`).upsert({ page_id: undo.id, data: undo.prevDraft }, { onConflict: "page_id" });
    if (draft.error) return undone("The page is back as it was, but your unpublished edits to it could not be restored.");
  }
  if (undo.publish) {
    const back = { before: undo.shown.after, after: undo.shown.before };
    const carried = await carryToOtherPages(db, siteId, undo.id, { draft: { before: EMPTY_PAGE, after: EMPTY_PAGE }, live: back });
    if (carried.failed.length) console.error("Shared content was not put back on:", carried.failed.join(", "));
  }
  return { ok: true };
}

async function undoPostStatus(db: Db, siteId: string, undo: Extract<UndoRecord, { kind: "post_status" }>): Promise<UndoResult> {
  const patch = undo.publish ? { status: "draft", published_at: undo.publishedAt } : { status: "published", published_at: undo.publishedAt };
  const saved = await db.from("blog_posts").update(patch).eq("id", undo.id).eq("site_id", siteId).eq("status", undo.publish ? "published" : "draft").select("id");
  return undone(saved.error?.message ?? (saved.data?.length ? null : UNDO_STALE));
}

/** The undo for every kind of applied change, typed over all UndoRecord kinds. */
const UNDOERS: { [K in UndoRecord["kind"]]: Undoer<K> } = {
  profile: undoProfile,
  product: undoNewProduct,
  product_update: undoProductUpdate,
  blog_post: undoBlogPost,
  stock: undoStock,
  prices: undoPrices,
  page: undoPage,
  new_page: undoPage,
  product_photos: undoProductPhotos,
  new_items: undoNewItems,
  item_update: async (db, siteId, undo) => undone(await writeItem(db, siteId, undo.id, undo.after, undo.before, UNDO_STALE)),
  removed_items: undoRemovedItems,
  removed_products: undoRemovedProducts,
  product_order: undoProductOrder,
  menu_order: async (db, siteId, undo) => undone(await writeMenuOrder(db, siteId, undo.after, undo.before, "Your menu was changed again after this, so I left it alone.")),
  shop_settings: undoShopSettings,
  colors: undoColors,
  logo: async (db, siteId, undo) => undone(await writeLogo(db, siteId, undo.after, undo.before, "Your logo was changed again after this, so I left it alone.")),
  page_status: undoPageStatus,
  post_update: async (db, siteId, undo) => undone(await writePost(db, siteId, undo.id, undo.after, undo.before, UNDO_STALE)),
  post_status: undoPostStatus,
};

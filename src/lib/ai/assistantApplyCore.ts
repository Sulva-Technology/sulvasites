// Applies (and undoes) an approved "Ask AI" proposal against a given Supabase client. The browser
// passes the signed-in user's client (RLS applies); the WhatsApp bot passes a service client after
// checking the sender owns the site. Only content changes: a live page stays live, a draft stays a draft.
import type { SupabaseClient } from "@supabase/supabase-js";

import { validatePageData, type PageData, type Section } from "@/lib/pageSchema";
import { attachmentUrlPrefix } from "@/lib/ai/agent/attachments";
import { placePhoto } from "@/lib/ai/agent/photoPlacement";
import { sameData as same } from "@/lib/sharedContent";
import { carryToOtherPages, editorData, loadSitePages, type PageTable, type SitePage } from "@/lib/sitePages";
import { slugify } from "@/lib/slugify";
import { ensureShopEnabled } from "@/lib/shop/autoEnable";
import { uniquePageKey } from "@/templates/pagePresets";

import {
  PROFILE_COLUMNS,
  profileFromRow,
  profileUpdatePayload,
  type AssistantAction,
  type ProfileFields,
  uniquePostSlug,
} from "./siteAssistant";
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
  | { kind: "blog_post"; id: string; title: string; body: string; published: boolean };

/** Choices made in the panel that are not part of the proposal itself. */
export type ApplyOptions = {
  /** Which suggested photo to use for a new product; null = none. Defaults to the first. */
  imageIndex?: number | null;
  /** Which picture an attached photo replaces; null = add it beside the others. Defaults to the suggested one. */
  photoSlot?: number | null;
  /** Rounding for adjust_prices, in naira. Defaults to the suggested one. */
  roundTo?: number | null;
};

export type ApplyResult = { ok: true; key: string; undo: UndoRecord } | { ok: false; error: string };
export type UndoResult = { ok: true } | { ok: false; error: string };

const STALE =
  "This part of the page changed after I suggested the edit, so I didn't overwrite it. Ask me again to get a fresh suggestion.";
const PRICES_STALE = "Some of these prices changed after I suggested this, so I left them all as they are. Ask me again to get a fresh suggestion.";
const PRICES_UNDO_STALE = "Some of these prices were changed again after this, so I left them all alone. Change them on your products page instead.";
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

const PRICES_HALF_DONE = "Some prices changed and some did not. Check them on your products page before you try again.";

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
    return db.from(g.table).update(patch).eq("site_id", siteId).eq("price_kobo", toBefore ? g.after : g.before).in("id", g.ids).select("id");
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

async function readPage(db: Db, siteId: string, table: PageTable, by: { id: string } | { key: string }): Promise<{ page: EditablePage | null; error?: string }> {
  let all: SitePage[];
  try {
    all = await loadSitePages(db, siteId);
  } catch (e) {
    return { page: null, error: (e as { message?: string })?.message ?? "Your pages could not be read." };
  }
  const row = all.find((p) => p.table === table && ("id" in by ? p.id === by.id : p.key === by.key));
  if (!row) return { page: null };
  return { page: { ...row, data: row.draft ?? row.live, shown: editorData(row, all), hasDraft: Boolean(row.draft) } };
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
};

export async function applyAssistantActionWith(db: Db, siteId: string, action: AssistantAction, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const apply = APPLIERS[action.type] as Applier<ActionType>;
  return apply(db, siteId, action as never, opts);
}

type Undoer<K extends UndoRecord["kind"]> = (db: Db, siteId: string, undo: Extract<UndoRecord, { kind: K }>) => Promise<UndoResult>;

/** Reverses an applied proposal, but only if nobody has changed that content since. */
export async function undoAssistantActionWith(db: Db, siteId: string, undo: UndoRecord): Promise<UndoResult> {
  const run = UNDOERS[undo.kind] as Undoer<UndoRecord["kind"]>;
  return run(db, siteId, undo as never);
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
};

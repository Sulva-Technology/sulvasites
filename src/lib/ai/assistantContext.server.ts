// Loads what "Ask AI" needs to know about a site (pages, profile, shop, blog) and its monthly usage,
// with the service role. Shared by the dashboard assistant route and the WhatsApp bot. Server only.
import { blogLabelFor } from "@/lib/blog/blogPath";
import { loadBookingConfig } from "@/lib/booking/config";
import { loadSiteEvents } from "@/lib/events/load.server";
import { navPagesFrom } from "@/lib/navPages";
import { bookingRange, orderRange, RECORD_LIMIT, type BookingRow, type MessageRow, type OrderRow } from "@/lib/ai/agent/records";
import type { ReadEnv } from "@/lib/ai/agent/readTools";
import { POST_SELECT, postFromRow } from "@/lib/ai/assistantApplyCore";
import { MAX_LIST_ITEMS, listsFromRows, type ListSnapshot } from "@/lib/ai/listItems";
import { MAX_SHOP_PRODUCTS, shopFromRows, type ShopSnapshot } from "@/lib/ai/shopAssistant";
import { settingsFromRow, type ShopSettings } from "@/lib/ai/shopSettings";
import { cleanPalette } from "@/lib/ai/siteColors";
import { templateSupportsShop } from "@/templates/meta";
import type { SectionTarget } from "@/lib/businessData/kinds";
import {
  PROFILE_COLUMNS,
  USAGE_COUNTED,
  monthStartIso,
  profileFromRow,
  type BlogSnapshot,
  type SiteSnapshot,
  type SnapshotPage,
} from "@/lib/ai/siteAssistant";
import type { PageData } from "@/lib/pageSchema";
import { fillFromSite } from "@/lib/sharedContent";
import { byPageOrder } from "@/lib/sitePages";
import { supabaseService } from "@/lib/supabase/admin.server";

/** This month's usage rows of one kind, or null when metering is unavailable (migration 013 not run). */
export async function usedThisMonth(siteId: string, feature: string = USAGE_COUNTED): Promise<number | null> {
  const { count, error } = await supabaseService()
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("site_id", siteId)
    .eq("feature", feature)
    .gte("created_at", monthStartIso());
  if (error) {
    console.error("ai_usage count failed (run migration 013_ai_usage.sql):", error.message);
    return null;
  }
  return count ?? 0;
}

type Rows = Record<string, unknown>[];

/** Every row up to `max`, a page at a time: the database returns at most 1,000 (or fewer) per request. */
async function allRows(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; count: number | null; error: { message: string } | null }>,
  max = Infinity,
): Promise<{ data: Rows; count: number; error: { message: string } | null }> {
  const data: Rows = [];
  for (;;) {
    const r = await page(data.length, Math.min(data.length + 1000, max) - 1);
    if (r.error) return { data, count: 0, error: r.error };
    data.push(...((r.data ?? []) as Rows));
    const count = r.count ?? data.length;
    if (!r.data?.length || data.length >= Math.min(count, max)) return { data, count, error: null };
  }
}

/** Products, categories and stock for the prompt. Null when the shop tables cannot be read (the assistant then says so). */
async function loadShop(siteId: string): Promise<ShopSnapshot | null> {
  const db = supabaseService();
  const [cats, prods, vars] = await Promise.all([
    db.from("product_categories").select("id, name").eq("site_id", siteId).order("position"),
    allRows(
      (from, to) =>
        db
          .from("products")
          .select("id, name, slug, description, images, price_kobo, compare_at_kobo, category_id, active, featured, position", { count: "exact" })
          .eq("site_id", siteId)
          .order("position")
          .order("id")
          .range(from, to),
      MAX_SHOP_PRODUCTS,
    ),
    allRows((from, to) =>
      db
        .from("product_variants")
        .select("id, product_id, options, price_kobo, stock, position", { count: "exact" })
        .eq("site_id", siteId)
        .order("position")
        .order("id")
        .range(from, to),
    ),
  ]);
  if (cats.error || prods.error || vars.error) {
    console.error("shop load failed for the assistant:", (cats.error ?? prods.error ?? vars.error)?.message);
    return null;
  }
  return shopFromRows({
    categories: (cats.data ?? []) as Record<string, unknown>[],
    products: prods.data,
    variants: vars.data,
    total: prods.count,
  });
}

/** The site's posts for the prompt. Null when the blog table cannot be read (migration 017 not run). */
async function loadBlog(siteId: string, templateKey: string): Promise<BlogSnapshot | null> {
  const { data, error } = await supabaseService()
    .from("blog_posts")
    .select("id, title, slug, status")
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("blog load failed for the assistant:", error.message);
    return null;
  }
  return {
    label: blogLabelFor(templateKey),
    posts: ((data ?? []) as Array<{ id: string; title: string; slug: string; status: string }>).map((r) => ({
      id: r.id,
      title: r.title,
      slug: r.slug,
      status: r.status === "published" ? "published" : "draft",
    })),
  };
}

/** The menu, services and other lists. Null when they cannot be read (migration 009 not run). */
async function loadLists(siteId: string, templateKey: string): Promise<ListSnapshot | null> {
  const db = supabaseService();
  const [items, hidden] = await Promise.all([
    allRows((from, to) => db.from("business_items").select("id, kind, position, name, price_kobo, data, active", { count: "exact" })
      .eq("site_id", siteId).order("position").order("id").range(from, to), MAX_LIST_ITEMS),
    db.from("hidden_business_sections").select("section").eq("site_id", siteId),
  ]);
  if (items.error) {
    console.error("lists load failed for the assistant:", items.error.message);
    return null;
  }
  return listsFromRows(templateKey, items.data, hidden.error ? [] : ((hidden.data ?? []) as Array<{ section: SectionTarget }>).map((r) => r.section));
}

/** Null when the design has no shop or the settings cannot be read. */
async function loadShopSettings(siteId: string, templateKey: string): Promise<ShopSettings | null> {
  if (!templateSupportsShop(templateKey)) return null;
  const { data, error } = await supabaseService().from("shop_settings").select("enabled, delivery_fee_kobo, delivery_zones, pickup_enabled, pickup_note").eq("site_id", siteId).maybeSingle();
  if (error) {
    console.error("shop settings load failed for the assistant:", error.message);
    return null;
  }
  return settingsFromRow(data as Record<string, unknown> | null);
}

/** Paid orders still to be delivered or collected. Null when the shop tables cannot be read. */
async function loadWaitingOrders(siteId: string): Promise<SiteSnapshot["waitingOrders"]> {
  const { data, error } = await supabaseService().from("orders").select("id, reference, customer_name, total_kobo").eq("site_id", siteId).eq("status", "paid").is("refund_reference", null).order("created_at").limit(30);
  if (error) {
    console.error("waiting orders load failed for the assistant:", error.message);
    return null;
  }
  return ((data ?? []) as Array<{ id: string; reference: string; customer_name: string | null; total_kobo: number }>)
    .map((o) => ({ id: o.id, reference: o.reference, name: (o.customer_name ?? "").replace(/\s+/g, " ").trim().slice(0, 60), totalKobo: Number(o.total_kobo) }));
}

/** The menu links that can move. Null when the order cannot be saved (migration 052 not run). */
async function loadMenu(siteId: string, templateKey: string, pages: SnapshotPage[], blog: boolean): Promise<SiteSnapshot["menu"]> {
  const db = supabaseService();
  const [site, booking, events] = await Promise.all([db.from("sites").select("nav_order").eq("id", siteId).maybeSingle(), loadBookingConfig(db, siteId), loadSiteEvents(siteId)]);
  if (site.error) {
    console.error("menu order load failed for the assistant (run migration 052_menu_order.sql):", site.error.message);
    return null;
  }
  const saved = (site.data as { nav_order: string[] | null } | null)?.nav_order ?? null;
  const keys = pages.filter((p) => p.kind === "extra" && p.status === "published").map((p) => p.key);
  return { saved, items: navPagesFrom(templateKey, keys, { blog, booking: !!booking, events: !!events?.length }, saved).map((p) => ({ key: p.key, label: p.label })) };
}

/** Everything the assistant knows about a site, for the dashboard and WhatsApp alike. Null when there is no such site. */
export async function loadAssistantSite(siteId: string): Promise<SiteSnapshot | null> {
  const [snapshot, shop] = await Promise.all([loadSnapshot(siteId), loadShop(siteId)]);
  if (!snapshot) return null;
  const { templateKey } = snapshot;
  const [blog, lists, shopSettings, waitingOrders] = await Promise.all([loadBlog(siteId, templateKey), loadLists(siteId, templateKey), loadShopSettings(siteId, templateKey), loadWaitingOrders(siteId)]);
  const menu = await loadMenu(siteId, templateKey, snapshot.pages, Boolean(blog?.posts.some((p) => p.status === "published")));
  return { ...snapshot, shop, blog, lists, shopSettings, waitingOrders, menu };
}

/** What customers sent in, and one blog post in full. The caller has already checked that this person runs the site. */
export function siteReads(siteId: string): Pick<ReadEnv, "orders" | "bookings" | "inbox" | "post"> {
  const db = supabaseService();
  const failed = (what: string, message: string) => {
    console.error(`${what} load failed for the assistant:`, message);
    return null;
  };
  return {
    async orders(period) {
      const { from, to } = orderRange(period, Date.now());
      const { data, error, count } = await db.from("orders")
        .select("reference, status, customer_name, total_kobo, delivery_method, created_at, order_items(name, variant_label, quantity)", { count: "exact" })
        .eq("site_id", siteId).gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).limit(RECORD_LIMIT);
      if (error) return failed("orders", error.message);
      type Row = { reference: string; status: string; customer_name: string | null; total_kobo: number; delivery_method: string; created_at: string; order_items: Array<{ name: string; variant_label: string | null; quantity: number }> | null };
      const rows = ((data ?? []) as unknown as Row[]).map((o): OrderRow => ({
        reference: o.reference, status: o.status, name: o.customer_name ?? "", totalKobo: Number(o.total_kobo), delivery: o.delivery_method, createdAt: o.created_at,
        items: (o.order_items ?? []).map((i) => ({ name: i.name, option: i.variant_label ?? "", quantity: i.quantity })),
      }));
      return { rows, total: count ?? rows.length };
    },
    async bookings(period) {
      const { by, from, to } = bookingRange(period, Date.now());
      // "held" is somebody still paying the deposit, not a booking yet.
      const { data, error, count } = await db.from("bookings")
        .select("reference, resource_name, kind, starts_at, ends_at, units, guests, name, total_kobo, status, payment_status, created_at", { count: "exact" })
        .eq("site_id", siteId).neq("status", "held").gte(by, from).lt(by, to).order(by, { ascending: by === "starts_at" && period !== "past" }).limit(RECORD_LIMIT);
      if (error) return failed("bookings", error.message);
      type Row = { reference: string; resource_name: string; kind: BookingRow["kind"]; starts_at: string; ends_at: string; units: number; guests: number; name: string; total_kobo: number; status: string; payment_status: string; created_at: string };
      const rows = ((data ?? []) as unknown as Row[]).map((b): BookingRow => ({
        reference: b.reference, what: b.resource_name, kind: b.kind, startsAt: b.starts_at, endsAt: b.ends_at, units: b.units, guests: b.guests, name: b.name,
        totalKobo: Number(b.total_kobo), status: b.status, payment: b.payment_status, createdAt: b.created_at,
      }));
      return { rows, total: count ?? rows.length };
    },
    async inbox() {
      const mine = () => db.from("inbox_messages").select("kind, name, message, status, created_at", { count: "exact" }).eq("site_id", siteId).eq("is_spam", false);
      const [all, unread] = await Promise.all([
        mine().neq("status", "archived").order("created_at", { ascending: false }).limit(RECORD_LIMIT),
        mine().eq("status", "new").limit(1),
      ]);
      if (all.error || unread.error) return failed("inbox", (all.error ?? unread.error)!.message);
      type Row = { kind: string; name: string | null; message: string | null; status: string; created_at: string };
      const rows = ((all.data ?? []) as unknown as Row[]).map((m): MessageRow => ({ kind: m.kind, name: m.name ?? "", message: m.message ?? "", status: m.status, createdAt: m.created_at }));
      return { rows, total: all.count ?? rows.length, unread: unread.count ?? 0 };
    },
    async post(slug) {
      const { data, error } = await db.from("blog_posts").select(POST_SELECT).eq("site_id", siteId).eq("slug", slug).maybeSingle();
      if (error) return failed("blog post", error.message);
      return data ? postFromRow(data as unknown as Record<string, unknown>) : null;
    },
  };
}

async function loadSnapshot(siteId: string): Promise<SiteSnapshot | null> {
  const db = supabaseService();
  const [siteRes, profileRes, pagesRes, extraRes] = await Promise.all([
    db.from("sites").select("template_key, slug, status").eq("id", siteId).maybeSingle(),
    db.from("business_profiles").select(`${PROFILE_COLUMNS}, theme_colors, brand_colors, logo_asset_id`).eq("site_id", siteId).maybeSingle(),
    db.from("pages").select("key, status, data, draft:pages_drafts(data)").eq("site_id", siteId),
    db.from("extra_pages").select("key, status, data, draft:extra_pages_drafts(data)").eq("site_id", siteId),
  ]);
  if (siteRes.error || pagesRes.error || extraRes.error) {
    throw new Error("Could not load the site's pages.");
  }
  if (!siteRes.data) return null;

  const row = profileRes.data as Record<string, unknown> | null;
  const profile = profileFromRow(row);
  const templateKey = String(siteRes.data.template_key ?? "");

  const toPage = (kind: SnapshotPage["kind"]) => (r: Record<string, unknown>): SnapshotPage => {
    // Saved, unpublished edits are what the owner sees in the editor, so that is the page to talk about.
    const draft = (r.draft as { data?: unknown } | null)?.data;
    const data = (draft ?? r.data ?? {}) as Partial<PageData>;
    return {
      key: String(r.key),
      kind,
      status: r.status === "published" ? "published" : "draft",
      ...(draft ? { unpublishedEdits: true } : {}),
      data: {
        seo: data.seo ?? { title: "", description: "" },
        sections: Array.isArray(data.sections) ? data.sections : [],
      },
    };
  };
  const coreOrder = ["home", "about", "contact"];
  const core = ((pagesRes.data ?? []) as Record<string, unknown>[])
    .map(toPage("core"))
    .sort((a, b) => coreOrder.indexOf(a.key) - coreOrder.indexOf(b.key));
  const extra = ((extraRes.data ?? []) as Record<string, unknown>[]).map(toPage("extra")).sort(byPageOrder);
  // Lists a page shares with the rest of the site are shown on it, so the assistant sees them there too.
  const pages = [...core, ...extra];
  const filled = pages.map((p) => ({
    ...p,
    data: fillFromSite(p.data, pages.filter((o) => o !== p).map((o) => o.data), { home: p.kind === "core" && p.key === "home" }),
  }));

  return {
    templateKey,
    businessName: profile.business_name || String(siteRes.data.slug ?? ""),
    profile,
    pages: filled,
    siteLive: siteRes.data.status === "published",
    look: row && {
      theme: cleanPalette(templateKey, (row.theme_colors as Record<string, unknown> | null)?.[templateKey]),
      brand: row.brand_colors,
      logoAssetId: typeof row.logo_asset_id === "string" ? row.logo_asset_id : null,
    },
  };
}

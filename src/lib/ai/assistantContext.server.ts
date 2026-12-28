// Loads what "Ask AI" needs to know about a site (pages, profile, shop, blog) and its monthly usage,
// with the service role. Shared by the dashboard assistant route and the WhatsApp bot. Server only.
import { blogLabelFor } from "@/lib/blog/blogPath";
import { MAX_SHOP_PRODUCTS, shopFromRows, type ShopSnapshot } from "@/lib/ai/shopAssistant";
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
export async function loadShop(siteId: string): Promise<ShopSnapshot | null> {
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
export async function loadBlog(siteId: string, templateKey: string): Promise<BlogSnapshot | null> {
  const { data, error } = await supabaseService()
    .from("blog_posts")
    .select("title, slug, status")
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("blog load failed for the assistant:", error.message);
    return null;
  }
  return {
    label: blogLabelFor(templateKey),
    posts: ((data ?? []) as Array<{ title: string; slug: string; status: string }>).map((r) => ({
      title: r.title,
      slug: r.slug,
      status: r.status === "published" ? "published" : "draft",
    })),
  };
}

export async function loadSnapshot(siteId: string): Promise<SiteSnapshot | null> {
  const db = supabaseService();
  const [siteRes, profileRes, pagesRes, extraRes] = await Promise.all([
    db.from("sites").select("template_key, slug").eq("id", siteId).maybeSingle(),
    db.from("business_profiles").select(PROFILE_COLUMNS).eq("site_id", siteId).maybeSingle(),
    db.from("pages").select("key, status, data, draft:pages_drafts(data)").eq("site_id", siteId),
    db.from("extra_pages").select("key, status, data, draft:extra_pages_drafts(data)").eq("site_id", siteId),
  ]);
  if (siteRes.error || pagesRes.error || extraRes.error) {
    throw new Error("Could not load the site's pages.");
  }
  if (!siteRes.data) return null;

  const profile = profileFromRow(profileRes.data as Record<string, unknown> | null);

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
    templateKey: String(siteRes.data.template_key ?? ""),
    businessName: profile.business_name || String(siteRes.data.slug ?? ""),
    profile,
    pages: filled,
  };
}

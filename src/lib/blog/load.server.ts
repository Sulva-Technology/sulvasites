import { cache } from "react";
import { createClient } from "@supabase/supabase-js";

import { blogLabelFor, POSTS_PER_PAGE } from "./blogPath";
import type { BlogData, BlogListing, BlogPost } from "./types";

/** Anon (RLS-enforced) client: only published, already-dated posts of published sites. */
function anonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const LIST_COLS =
  "id, slug, title, excerpt, cover_url, cover_alt, author_name, tags, featured, read_minutes, published_at, updated_at, seo_title, seo_description";

type Row = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  cover_url: string | null;
  cover_alt: string | null;
  author_name: string | null;
  tags: string[] | null;
  featured: boolean | null;
  read_minutes: number | null;
  published_at: string;
  updated_at: string;
  seo_title: string | null;
  seo_description: string | null;
};

export function mapPostRow(r: Row): BlogPost {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt ?? "",
    coverUrl: r.cover_url,
    coverAlt: r.cover_alt ?? "",
    authorName: r.author_name ?? "",
    tags: Array.isArray(r.tags) ? r.tags : [],
    featured: !!r.featured,
    publishedAt: r.published_at,
    updatedAt: r.updated_at,
    readMinutes: Math.max(1, r.read_minutes ?? 1),
    seoTitle: r.seo_title ?? "",
    seoDescription: r.seo_description ?? "",
  };
}

/**
 * The site's published posts, newest first (no bodies), or null when there are none or the table
 * isn't there yet (before migration 017). Cached per request.
 */
export const loadPublicBlog = cache(async (siteId: string, templateKey: string, strict = false): Promise<BlogData | null> => {
  try {
    const { data, error } = await anonClient()
      .from("blog_posts")
      .select(LIST_COLS)
      .eq("site_id", siteId)
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1000);
    if (error) throw error;
    if (!data || data.length === 0) return null;
    return { siteId, label: blogLabelFor(templateKey), posts: (data as Row[]).map(mapPostRow) };
  } catch (error) {
    if (strict) throw error;
    return null;
  }
});

export const loadBlogListing = cache(async (siteId: string, page: number, tag?: string): Promise<BlogListing | null> => {
  const db = anonClient();
  const now = new Date().toISOString();
  const posts = (count = false) => db.from("blog_posts").select(LIST_COLS, count ? { count: "exact" } : undefined)
    .eq("site_id", siteId).eq("status", "published").lte("published_at", now)
    .order("published_at", { ascending: false }).order("id", { ascending: false });
  const topicsRequest = db.rpc("blog_archive_topics", { p_site_id: siteId });
  let lead: BlogPost | undefined;
  if (!tag) {
    const featured = await posts().eq("featured", true).limit(1).maybeSingle<Row>();
    if (featured.error) throw featured.error;
    const newest = featured.data ? featured : await posts().limit(1).maybeSingle<Row>();
    if (newest.error) throw newest.error;
    if (newest.data) lead = mapPostRow(newest.data);
  }
  const start = (page - 1) * POSTS_PER_PAGE;
  let window = posts(true).range(start, start + POSTS_PER_PAGE - 1);
  if (tag) window = window.contains("tag_slugs", [tag]);
  if (lead) window = window.neq("id", lead.id);
  const [listing, topics] = await Promise.all([window, topicsRequest]);
  if (listing.error && listing.error.code !== "PGRST103") throw listing.error;
  if (topics.error) throw topics.error;
  if (listing.count === null && !listing.error) throw new Error("Blog archive count unavailable");
  const items = (listing.data as Row[] | null)?.map(mapPostRow) ?? [];
  if (!items.length && (page > 1 || !lead)) return null;
  return {
    items, lead, topics: topics.data ?? [], total: (listing.count ?? 0) + (lead ? 1 : 0),
    pages: Math.max(1, Math.ceil((listing.count ?? 0) / POSTS_PER_PAGE)),
  };
});

export async function listPublishedPostLinks(siteId: string): Promise<{ slug: string; updated_at: string }[]> {
  const db = anonClient();
  const now = new Date().toISOString();
  const pageSize = 250;
  const posts: { slug: string; updated_at: string }[] = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await db.from("blog_posts").select("slug, updated_at")
      .eq("site_id", siteId).eq("status", "published").lte("published_at", now)
      .order("published_at", { ascending: false }).order("id", { ascending: false })
      .range(start, start + pageSize - 1);
    if (error?.code === "PGRST103") return posts;
    if (error) throw error;
    posts.push(...data);
    if (data.length < pageSize) return posts;
  }
}

/** True when the site has at least one live post (cheap check for the nav on every page). */
export const hasPublishedPosts = cache(async (siteId: string): Promise<boolean> => {
  try {
    const { data, error } = await anonClient()
      .from("blog_posts")
      .select("id")
      .eq("site_id", siteId)
      .eq("status", "published")
      .lte("published_at", new Date().toISOString())
      .limit(1);
    return !error && !!data && data.length > 0;
  } catch {
    return false;
  }
});

export const loadPublishedPost = cache(async (siteId: string, slug: string): Promise<{ post: BlogPost; body: string } | null> => {
  const { data, error } = await anonClient()
    .from("blog_posts")
    .select(`${LIST_COLS}, body`)
    .eq("site_id", siteId)
    .eq("slug", slug)
    .eq("status", "published")
    .lte("published_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as Row & { body: string | null };
  return { post: mapPostRow(row), body: row.body ?? "" };
});

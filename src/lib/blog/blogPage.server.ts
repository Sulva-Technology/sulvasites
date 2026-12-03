import type { Metadata } from "next";

import { buildSiteMetadata, type PublicSiteContext } from "@/lib/publicSite.server";

import { blogLabelFor, blogPath, parseBlogPath, relatedPosts, tagLabel } from "./blogPath";
import { loadBlogListing, loadPublishedPost, loadPublicBlog } from "./load.server";
import { sanitizePostHtml } from "./sanitize";
import type { BlogData, BlogListing, BlogPost, BlogView } from "./types";

export type BlogPageContext = {
  ctx: PublicSiteContext;
  blog: BlogData;
  view: BlogView;
  listing?: BlogListing;
  /** Set on post views. */
  post?: BlogPost;
  /** Sanitised body HTML (post views). */
  bodyHtml?: string;
};

/**
 * Resolves a /blog request, or null (=> 404) when the path is malformed, the site has no published
 * posts, or the post / tag / page doesn't exist.
 */
export async function loadBlogPage(
  ctx: PublicSiteContext | null,
  segments: string[] | undefined,
): Promise<BlogPageContext | null> {
  if (!ctx) return null;
  const view = parseBlogPath(segments);
  if (!view) return null;
  const { site } = ctx.siteData;
  if (view.kind === "post") {
    const [article, catalogue] = await Promise.all([
      loadPublishedPost(site.id, view.slug),
      loadPublicBlog(site.id, site.template_key),
    ]);
    if (!article) return null;
    const blog = catalogue ?? { siteId: site.id, label: blogLabelFor(site.template_key), posts: [article.post] };
    return { ctx, blog, view, post: article.post, bodyHtml: sanitizePostHtml(article.body) };
  }

  const listing = await loadBlogListing(site.id, view.page, view.kind === "tag" ? view.tag : undefined);
  if (!listing) return null;
  const blog = { siteId: site.id, label: blogLabelFor(site.template_key), posts: listing.items };
  return { ctx, blog, view, listing };
}

export function blogRelated(page: BlogPageContext): BlogPost[] {
  return page.post ? relatedPosts(page.blog.posts, page.post, 3) : [];
}

export function canonicalBlogUrl(ctx: PublicSiteContext, view: BlogView): string | undefined {
  return ctx.canonicalHost ? `https://${ctx.canonicalHost}${blogPath(view)}` : undefined;
}

export function buildBlogMetadata(page: BlogPageContext): Metadata {
  const { ctx, blog, view, post } = page;
  const name = ctx.siteData.profile.business_name;
  let title = `${blog.label} | ${name}`;
  let description = `News, ideas and stories from ${name}.`;
  if (view.kind === "tag") {
    title = `${tagLabel(blog.posts, view.tag) ?? view.tag} | ${blog.label} | ${name}`;
  } else if (post) {
    title = post.seoTitle || `${post.title} | ${name}`;
    description = post.seoDescription || post.excerpt || description;
  }
  if (view.kind !== "post" && view.page > 1) title = `${title} (page ${view.page})`;

  const meta = buildSiteMetadata(ctx, { kind: "extra", key: "blog", data: { seo: { title, description }, sections: [] } });
  const canonical = canonicalBlogUrl(ctx, view);
  const origin = ctx.canonicalHost ? `https://${ctx.canonicalHost}` : undefined;
  const og = meta.openGraph as Record<string, unknown> | null | undefined;
  const image = post?.coverUrl ?? undefined;

  return {
    ...meta,
    keywords: post?.tags.length ? post.tags.join(", ") : undefined,
    authors: post?.authorName ? [{ name: post.authorName }] : meta.authors,
    openGraph: {
      ...(og as object),
      url: canonical,
      ...(post
        ? {
            type: "article",
            publishedTime: post.publishedAt,
            modifiedTime: post.updatedAt,
            tags: post.tags,
            ...(post.authorName ? { authors: [post.authorName] } : {}),
          }
        : {}),
      ...(image ? { images: [{ url: image, alt: post?.coverAlt || title }] } : {}),
    } as Metadata["openGraph"],
    twitter: image ? { card: "summary_large_image", title, description, images: [image] } : meta.twitter,
    alternates: {
      ...(canonical ? { canonical } : {}),
      ...(origin ? { types: { "application/rss+xml": [{ url: `${origin}/blog/feed.xml`, title: `${name} ${blog.label}` }] } } : {}),
    },
  };
}

/** schema.org BlogPosting for posts, Blog for lists. */
export function buildBlogJsonLd(page: BlogPageContext) {
  const { ctx, blog, view, post } = page;
  const name = ctx.siteData.profile.business_name;
  const url = canonicalBlogUrl(ctx, view);
  const publisher = {
    "@type": "Organization",
    name,
    ...(ctx.logoUrl && { logo: { "@type": "ImageObject", url: ctx.logoUrl } }),
  };
  if (post) {
    return {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      ...(post.excerpt && { description: post.excerpt }),
      ...(post.coverUrl && { image: [post.coverUrl] }),
      datePublished: post.publishedAt,
      dateModified: post.updatedAt,
      author: post.authorName ? { "@type": "Person", name: post.authorName } : publisher,
      publisher,
      ...(url && { url, mainEntityOfPage: url }),
      ...(post.tags.length > 0 && { keywords: post.tags.join(", ") }),
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: `${name} ${blog.label}`,
    ...(url && { url }),
    publisher,
  };
}

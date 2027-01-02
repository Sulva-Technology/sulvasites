import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";

import { getPublicAssetUrl } from "@/lib/assets";
import { navPagesFrom } from "@/lib/navPages";
import { hasPublishedPosts } from "@/lib/blog/load.server";
import { normalizeHostname } from "@/lib/domains";
import { primaryHostFor } from "@/lib/search/siteHosts.server";
import type { PageData, PageKey } from "@/lib/pageSchema";
import { validatePageData } from "@/lib/pageSchema";
import { fillPages } from "@/lib/sharedContent";
import {
  resolveSiteByHostname,
  resolveSiteBySlug,
  type SiteData,
} from "@/lib/siteResolver.server";
import { supabaseServer } from "@/lib/supabase/server";
import { businessJsonLd, fallbackDescription, fallbackTitle } from "@/lib/seo/businessSchema";
import type { NavPage } from "@/templates/registry";
import { loadBookingConfig } from "@/lib/booking/config";
import { loadSiteEvents } from "@/lib/events/load.server";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";

/**
 * Shared logic for every public site route:
 *   /[slug]/...          (platform subdomains + path-based preview)
 *   /d/[hostname]/...    (custom domains, rewritten by middleware)
 */

export type SiteLookup = "slug" | "hostname";

export type PublicSiteContext = {
  siteData: SiteData;
  /** Prefix for internal links: "" on a subdomain/custom domain, "/<slug>" on path-based access. */
  baseUrl: string;
  /** Host used for canonical URLs, OG images, and JSON-LD. */
  canonicalHost: string | undefined;
  proto: string;
  /** Query string that identifies this site to /api/og and /api/icon. */
  siteQuery: string;
  logoUrl: string | undefined;
  /** Google Search Console META verification value for a custom-domain primary host. */
  googleVerification?: string;
};

export type PublicPage =
  | { kind: "core"; key: PageKey; data: PageData }
  | { kind: "extra"; key: string; data: PageData };

function platformDomain() {
  return (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com")
    .trim()
    .toLowerCase();
}

/** Stored META token for a custom domain being verified in Search Console (written by the search cron). */
const googleVerificationFor = cache(async (host: string): Promise<string | undefined> => {
  const { data, error } = await supabaseServer()
    .from("site_search_index")
    .select("google_token")
    .eq("host", host)
    .eq("active", true)
    .maybeSingle();
  if (error || !data) return undefined;
  return (data as { google_token: string | null }).google_token ?? undefined;
});

// cache() dedupes the DB round-trips between generateMetadata and the page render.
const resolveBySlug = cache(resolveSiteBySlug);
const resolveByHostname = cache(resolveSiteByHostname);

export const loadPublicSite = cache(
  async (lookup: SiteLookup, value: string): Promise<PublicSiteContext | null> => {
    const h = await headers();
    const reqHost = normalizeHostname(h.get("x-forwarded-host") || h.get("host") || "");
    const proto =
      (h.get("x-forwarded-proto") || "https").split(",")[0]!.trim() || "https";

    const siteData =
      lookup === "slug" ? await resolveBySlug(value) : await resolveByHostname(value);
    if (!siteData) return null;

    const logoUrl = siteData.profile.logo_path
      ? getPublicAssetUrl(siteData.profile.logo_path)
      : undefined;

    // One canonical address per site (oldest active custom domain, else the subdomain), so a site
    // reachable on both is not indexed twice. Local and preview hosts keep their own address.
    const devHost = reqHost.includes("localhost") || reqHost.endsWith(".vercel.app");
    const primary = await primaryHostFor(siteData.site);

    if (lookup === "hostname") {
      return {
        siteData,
        baseUrl: "",
        canonicalHost: devHost ? reqHost : primary,
        proto,
        siteQuery: `hostname=${encodeURIComponent(value)}`,
        logoUrl,
        googleVerification: reqHost === primary ? await googleVerificationFor(primary) : undefined,
      };
    }

    const platform = platformDomain();
    const isSubdomain = reqHost === `${value}.${platform}`;
    const canonicalHost = devHost && reqHost ? reqHost : primary;

    return {
      siteData,
      baseUrl: isSubdomain ? "" : `/${value}`,
      canonicalHost,
      proto,
      siteQuery: `slug=${encodeURIComponent(value)}`,
      logoUrl,
    };
  },
);

/** Every published extra page with its content, in the order shared lists are borrowed in. */
const loadPublishedExtras = cache(async (siteId: string): Promise<Array<{ key: string; data: PageData }>> => {
  const { data, error } = await supabaseServer().from("extra_pages").select("key, data").eq("site_id", siteId).eq("status", "published");
  if (error || !data) return [];
  return (data as Array<{ key: string; data: unknown }>)
    .map(({ key, data }) => ({ key, data: validatePageData(data).ok ? (data as PageData) : EMPTY_PAGE }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
});

const EMPTY_PAGE: PageData = { seo: { title: "", description: "" }, sections: [] };

/**
 * The site's pages as visitors see them: a list left empty on one page (works, services, reviews...) shows
 * the one the site already has on another, so owners add things once. See lib/sharedContent.ts.
 */
export const loadSharedPages = cache(async (ctx: PublicSiteContext): Promise<{ core: SiteData["pages"]; extra: Map<string, PageData> }> => {
  const { pages, site } = ctx.siteData;
  const extras = await loadPublishedExtras(site.id);
  const filled = fillPages([
    { key: "home", data: pages.home },
    { key: "about", data: pages.about },
    { key: "contact", data: pages.contact },
    ...extras.map((e) => ({ key: `p/${e.key}`, data: e.data })),
  ]);
  return {
    core: { home: filled.get("home")!, about: filled.get("about")!, contact: filled.get("contact")! },
    extra: new Map(extras.map((e) => [e.key, filled.get(`p/${e.key}`)!])),
  };
});

/**
 * Published extra pages for the site's navigation, in template-preset order, then "Blog" once a
 * post is published (it replaces any extra page keyed "blog").
 */
export const loadNavPages = cache(
  async (siteId: string, templateKey: string): Promise<NavPage[]> => {
    const db = requireServiceClient();
    const [extras, blog, booking, events, order] = await Promise.all([
      loadPublishedExtras(siteId),
      hasPublishedPosts(siteId),
      db ? loadBookingConfig(db, siteId) : null,
      loadSiteEvents(siteId),
      // No such column until migration 052 runs: the design's order then.
      db ? db.from("sites").select("nav_order").eq("id", siteId).maybeSingle() : null,
    ]);
    const keys = extras.map((e) => e.key);
    return navPagesFrom(templateKey, keys, { blog, booking: !!booking, events: !!events?.length }, (order?.data as { nav_order: string[] | null } | null)?.nav_order ?? null);
  },
);

export const loadPublishedExtraPage = cache(
  async (siteId: string, key: string): Promise<PageData | null> => {
    const { data, error } = await supabaseServer()
      .from("extra_pages")
      .select("data")
      .eq("site_id", siteId)
      .eq("key", key)
      .eq("status", "published")
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const pageData = (data as { data: unknown }).data;
    return validatePageData(pageData).ok ? (pageData as PageData) : null;
  },
);

function pagePath(page: PublicPage) {
  if (page.kind === "extra") return `/p/${page.key}`;
  return page.key === "home" ? "" : `/${page.key}`;
}

function pageSeo(ctx: PublicSiteContext, page: PublicPage) {
  const name = ctx.siteData.profile.business_name;
  const { title, description } = page.data.seo;

  if (page.kind === "extra") {
    return {
      title: title || `${name} | ${page.key}`,
      description: description || `Learn more about ${name}.`,
    };
  }

  const { profile, site } = ctx.siteData;
  return {
    title: title || fallbackTitle(name, site.template_key, page.key, profile.tagline),
    description: description || fallbackDescription(name, page.key, profile),
  };
}

/** The page's link preview picture. `v` changes with the logo (and with the picture's design), so chat apps fetch the new one. */
function shareImageUrl(ctx: PublicSiteContext, origin: string, page: string) {
  const logo = /\/(\d+)-[^/]*$/.exec(ctx.siteData.profile.logo_path ?? "")?.[1] ?? "0";
  return `${origin}/api/og/site?${ctx.siteQuery}&page=${encodeURIComponent(page)}&v=2-${logo}`;
}

export function buildSiteMetadata(ctx: PublicSiteContext, page: PublicPage): Metadata {
  const name = ctx.siteData.profile.business_name;
  const { title, description } = pageSeo(ctx, page);

  const origin = ctx.canonicalHost ? `${ctx.proto}://${ctx.canonicalHost}` : undefined;
  const canonical = ctx.canonicalHost
    ? `https://${ctx.canonicalHost}${pagePath(page)}`
    : undefined;
  const ogPage = page.kind === "core" ? page.key : "home";
  const ogImageUrl = origin ? shareImageUrl(ctx, origin, ogPage) : undefined;
  const iconUrl = origin ? `${origin}/api/icon/site?${ctx.siteQuery}` : undefined;
  const logoUrl = ctx.logoUrl;

  return {
    metadataBase: origin ? new URL(origin) : undefined,
    title,
    description,
    authors: [{ name }],
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: name,
      images: [
        ...(ogImageUrl
          ? [
              {
                url: ogImageUrl,
                secureUrl: ogImageUrl,
                type: "image/jpeg",
                width: 1200,
                height: 630,
                alt: name,
              },
            ]
          : []),
        ...(logoUrl ? [{ url: logoUrl, secureUrl: logoUrl, alt: name }] : []),
      ],
      locale: "en_NG",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ogImageUrl ? [ogImageUrl] : logoUrl ? [logoUrl] : [],
    },
    icons: iconUrl
      ? {
          icon: [
            // Only on the site's own address: elsewhere /favicon.ico is Sulva's.
            ...(ctx.baseUrl === "" ? [{ url: `${origin}/favicon.ico`, sizes: "48x48" }] : []),
            { url: iconUrl, type: "image/png", sizes: "192x192" },
          ],
          apple: { url: `${iconUrl}&for=apple`, sizes: "180x180" },
        }
      : logoUrl
        ? { icon: logoUrl }
        : undefined,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
    alternates: canonical ? { canonical } : undefined,
    verification: ctx.googleVerification ? { google: ctx.googleVerification } : undefined,
  };
}

/** schema.org data for a page: the business on the home page, a ContactPage or WebPage elsewhere. */
export function buildStructuredData(ctx: PublicSiteContext, page: PublicPage) {
  const { profile, site } = ctx.siteData;
  const root = ctx.canonicalHost ? `https://${ctx.canonicalHost}/` : undefined;
  const url = ctx.canonicalHost ? `https://${ctx.canonicalHost}${pagePath(page)}` : undefined;
  const business = root ? { "@id": `${root}#business` } : undefined;
  const website = root ? { "@id": `${root}#website` } : undefined;

  if (page.kind === "core" && page.key === "home") {
    const origin = ctx.canonicalHost ? `${ctx.proto}://${ctx.canonicalHost}` : undefined;
    return businessJsonLd({
      templateKey: site.template_key,
      profile,
      url: root,
      logoUrl: ctx.logoUrl,
      imageUrl: origin ? shareImageUrl(ctx, origin, "home") : undefined,
    });
  }

  const { title, description } = pageSeo(ctx, page);
  return {
    "@context": "https://schema.org",
    "@type": page.kind === "core" && page.key === "contact" ? "ContactPage" : page.kind === "core" && page.key === "about" ? "AboutPage" : "WebPage",
    name: title,
    ...(description && { description }),
    ...(url && { url }),
    inLanguage: "en-NG",
    ...(website && { isPartOf: website }),
    ...(business && { about: business }),
  };
}

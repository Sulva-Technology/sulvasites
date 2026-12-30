// Search metadata and schema.org data for the Sulva Sites product pages (the platform domain).
// Pure: relative imports only (unit-tested).
import type { Metadata } from "next";

import { OFFERED_TIERS, PLAN_INFO, monthlyPrice } from "./pricing.ts";
import type { Faq } from "./content.ts";

export const BRAND = "Sulva Sites";
/** Other ways people write the name, for the site name Google shows above a result. */
export const BRAND_ALTERNATES = ["SulvaSites", "Sulva Site"];
export const TAGLINE = "Websites for Nigerian businesses";

export function platformHost(env: Record<string, string | undefined> = process.env): string {
  return (env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com").trim().toLowerCase();
}

export function platformOrigin(env?: Record<string, string | undefined>): string {
  return `https://${platformHost(env)}`;
}

/** The branded 1200×630 share image for a page title. */
export function ogImageUrl(title: string, origin = platformOrigin()): string {
  return `${origin}/api/og/platform?title=${encodeURIComponent(title)}`;
}

/**
 * Metadata for one product page: title, description, canonical URL, and the link preview that
 * WhatsApp, Facebook, X and LinkedIn show. `shareTitle` is the line on the share image.
 */
export function pageMetadata(p: { path: string; title: string; description: string; shareTitle?: string; index?: boolean }): Metadata {
  const origin = platformOrigin();
  const url = `${origin}${p.path === "/" ? "/" : p.path}`;
  const image = { url: ogImageUrl(p.shareTitle ?? p.title.replace(/ [|—] Sulva Sites$/, ""), origin), width: 1200, height: 630, alt: p.title };
  return {
    title: p.title,
    description: p.description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: BRAND, title: p.title, description: p.description, locale: "en_NG", images: [image] },
    twitter: { card: "summary_large_image", title: p.title, description: p.description, images: [image.url] },
    ...(p.index === false ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Organization + WebSite: who makes Sulva Sites, for the knowledge panel and sitelinks. */
export function brandJsonLd(origin = platformOrigin()) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: BRAND,
        alternateName: BRAND_ALTERNATES,
        url: `${origin}/`,
        logo: `${origin}/brand/sulva-icon-512.png`,
        description: `${TAGLINE}: a website with a dashboard, inbox, online shop and blog, live the same day.`,
        areaServed: { "@type": "Country", name: "Nigeria" },
        parentOrganization: { "@type": "Organization", name: "Sulvatech", url: "https://sulvatech.com" },
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: `${origin}/`,
        name: BRAND,
        alternateName: [...BRAND_ALTERNATES, new URL(origin).hostname],
        inLanguage: "en-NG",
        publisher: { "@id": `${origin}/#organization` },
      },
    ],
  };
}

/** The product with its real naira prices: the monthly prices a new customer pays today (`launch` = founding). */
export function productJsonLd(launch: boolean, origin = platformOrigin()) {
  const offers = OFFERED_TIERS.map((tier) => ({
    "@type": "Offer",
    name: `${PLAN_INFO[tier].name} plan`,
    price: String(monthlyPrice(tier, launch)),
    priceCurrency: "NGN",
    url: `${origin}/pricing`,
    availability: "https://schema.org/InStock",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: monthlyPrice(tier, launch),
      priceCurrency: "NGN",
      unitCode: "MON",
      referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MON" },
    },
  }));
  const prices = offers.map((o) => Number(o.price));
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${origin}/#product`,
    name: BRAND,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${origin}/`,
    description: `${TAGLINE}. Pick a design, we write your pages, and your site is live with a dashboard, enquiry inbox, online shop and blog.`,
    publisher: { "@id": `${origin}/#organization` },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "NGN",
      lowPrice: String(Math.min(...prices)),
      highPrice: String(Math.max(...prices)),
      offerCount: String(offers.length),
      offers,
    },
  };
}

/** FAQPage for questions shown on the page (they must be visible on the page they describe). */
export function faqJsonLd(items: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

export function breadcrumbJsonLd(trail: Array<{ name: string; path: string }>, origin = platformOrigin()) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: `${origin}${t.path}` })),
  };
}

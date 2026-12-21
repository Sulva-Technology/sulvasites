import type { MetadataRoute } from "next";

const PLATFORM = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com").toLowerCase();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: "*",
      allow: ["/", "/api/og/"],
      // /d/<host> is the internal path of customer domains: those sites are indexed on their own hosts.
      disallow: ["/admin", "/dashboard", "/api", "/dev", "/d/", "/login", "/change-password", "/forgot-password", "/no-access"],
    }],
    sitemap: `https://${PLATFORM}/sitemap.xml`,
  };
}

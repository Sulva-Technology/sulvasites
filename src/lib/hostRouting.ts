// Pure host → path routing used by middleware.ts. No Next.js imports, so it's unit-testable.

function stripPort(host: string) {
  return host.split(":")[0] ?? host;
}

export function normalizeHost(host: string) {
  const h = stripPort(host.trim().toLowerCase());
  if (!h) return "";
  return h.startsWith("www.") ? h.slice(4) : h;
}

export function isBypassPath(pathname: string) {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/login") ||
    // Owner back office, reachable from the site's own link (e.g. store.<platform>/dashboard).
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/change-password") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/no-access") ||
    pathname.startsWith("/d/") ||
    pathname.startsWith("/brand/") ||
    pathname === "/favicon.ico" ||
    // IndexNow key: one file served on every host. robots.txt / sitemap.xml are per site, so they rewrite.
    pathname === "/indexnow-key.txt"
  );
}

/**
 * The one address a site is canonical on and submitted to search engines under: its oldest active
 * custom domain, else its platform subdomain.
 */
export function primaryHost(
  slug: string,
  activeDomains: Array<{ hostname: string; created_at: string }>,
  platformDomain: string,
): string {
  const oldest = [...activeDomains].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))[0];
  return oldest ? normalizeHost(oldest.hostname) : `${slug}.${platformDomain.trim().toLowerCase()}`;
}

/** Which site a host serves: `{ slug }` for <slug>.<platform>, `{ hostname }` for a custom domain, null for the platform itself. */
export type SiteHostRef = { slug: string } | { hostname: string };

export function siteRefForHost(rawHost: string, platformDomain: string): SiteHostRef | null {
  const platform = platformDomain.trim().toLowerCase();
  const host = normalizeHost(rawHost);
  if (!host) return null;

  // Don't interfere with local / preview deployments (path-based routing works there).
  if (host.includes("localhost") || host.endsWith(".vercel.app")) return null;

  // Base platform domain keeps the admin entry at /
  if (host === platform) return null;

  if (host.endsWith(`.${platform}`)) {
    const sub = host.slice(0, -1 * `.${platform}`.length);
    const slug = sub.split(".")[0] || "";
    return slug ? { slug } : null;
  }

  return { hostname: host };
}

/**
 * Returns the internal pathname to rewrite to, or null to leave the request alone.
 *   <slug>.<platformDomain>/x  -> /<slug>/x
 *   custom.com/x               -> /d/custom.com/x
 */
export function rewritePathForHost(
  rawHost: string,
  pathname: string,
  platformDomain: string,
): string | null {
  if (isBypassPath(pathname)) return null;
  const ref = siteRefForHost(rawHost, platformDomain);
  if (!ref) return null;
  return "slug" in ref ? `/${ref.slug}${pathname}` : `/d/${ref.hostname}${pathname}`;
}

/**
 * On a site's own address the back office serves only that site. Returns where to send a request
 * for `pathname` (an /admin or /dashboard path), or null when it already belongs to the site.
 */
export function siteScopedRedirect(pathname: string, siteId: string): string | null {
  for (const base of ["/admin/sites", "/dashboard"]) {
    const area = base === "/dashboard" ? "/dashboard" : "/admin";
    if (pathname !== area && !pathname.startsWith(`${area}/`)) continue;
    const own = `${base}/${siteId}`;
    if (pathname === own || pathname.startsWith(`${own}/`)) return null;
    return own;
  }
  return null;
}

/** Comma-separated LEGACY_PLATFORM_DOMAINS ("sulvasites.sulvatech.com, old.example") as normalized hosts. */
export function parseLegacyDomains(raw: string | undefined): string[] {
  return (raw ?? "").split(",").map((d) => normalizeHost(d)).filter(Boolean);
}

/**
 * The host an old platform address moves to, or null to serve it as is. Keeps the subdomain:
 *   sulvasites.sulvatech.com       -> sulvasites.com
 *   bakery.sulvasites.sulvatech.com -> bakery.sulvasites.com
 * /api is never redirected, so webhooks still pointed at the old domain keep working.
 */
export function legacyPlatformHost(rawHost: string, pathname: string, platformDomain: string, legacy: string[]): string | null {
  if (pathname.startsWith("/api") || pathname.startsWith("/_next")) return null;
  const platform = normalizeHost(platformDomain);
  const host = normalizeHost(rawHost);
  if (!host || !platform) return null;
  for (const old of legacy) {
    if (old === platform) continue;
    if (host === old) return platform;
    if (host.endsWith(`.${old}`)) return `${host.slice(0, -old.length - 1)}.${platform}`;
  }
  return null;
}

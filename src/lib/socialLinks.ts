// Owners fill in their social pages as a username, a bare address or a full link. Visitors always get a full link.
// Pure; relative imports only (Node test runner).
export const SOCIAL_NETWORKS = {
  instagram: { label: "Instagram", base: "https://www.instagram.com/" },
  facebook: { label: "Facebook", base: "https://www.facebook.com/" },
  twitter: { label: "X (Twitter)", base: "https://x.com/" },
  x: { label: "X (Twitter)", base: "https://x.com/" },
  tiktok: { label: "TikTok", base: "https://www.tiktok.com/@" },
  youtube: { label: "YouTube", base: "https://www.youtube.com/@" },
  linkedin: { label: "LinkedIn", base: "https://www.linkedin.com/in/" },
} as const;
export type SocialNetwork = keyof typeof SOCIAL_NETWORKS;

const NETWORKS = Object.keys(SOCIAL_NETWORKS) as SocialNetwork[];
const OWN_SITE = /^(www\.|m\.|web\.)?(instagram|facebook|fb|twitter|x|tiktok|youtube|linkedin)\.(com|me)$/i;

/** The page a visitor should reach, or null when what was typed does not name one. */
export function socialUrl(network: SocialNetwork, value: unknown): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return null;

  const bare = v.replace(/^https?:\/\//i, "");
  const host = bare.split(/[/?#]/)[0]!;
  // An address: it has a site name and says which page on it. A dot alone can also be part of a username.
  if (bare !== v ? host.includes(".") : OWN_SITE.test(host) || (host.includes(".") && /\/./.test(bare))) {
    try {
      const url = new URL(bare === v ? `https://${v}` : v);
      return url.pathname.replace(/\/+$/, "") === "" ? null : url.toString();
    } catch {
      return null;
    }
  }

  const name = bare.replace(/^@/, "").replace(/\/+$/, "");
  return /^[A-Za-z0-9._-]{1,60}$/.test(name) ? `${SOCIAL_NETWORKS[network].base}${name}` : null;
}

/** A profile's `socials` for the public site: full links, and no link at all where there is no page to open. */
export function withSocialUrls(socials: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!socials) return null;
  const out = { ...socials };
  for (const n of NETWORKS) if (n in out) out[n] = socialUrl(n, out[n]);
  return out;
}

/** Full links to the owner's social pages, for schema.org `sameAs`. */
export function socialProfileUrls(socials: Record<string, unknown> | null | undefined): string[] {
  return [...new Set(NETWORKS.flatMap((n) => socialUrl(n, socials?.[n]) ?? []))];
}

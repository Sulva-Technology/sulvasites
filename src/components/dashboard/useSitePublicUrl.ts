import { useEffect, useState } from "react";

import { getAuthenticatedClient } from "@/lib/supabase/browser";

function platformDomain() {
  return (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "soothecontrols.site").trim().toLowerCase();
}

/** The site's public address, for "View" links (platform subdomain). */
export function useSitePublicUrl(siteId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const db = await getAuthenticatedClient();
      const { data } = await db.from("sites").select("slug, status").eq("id", siteId).maybeSingle();
      const row = data as { slug?: string; status?: string } | null;
      if (!cancelled && row?.slug) setUrl(`https://${row.slug}.${platformDomain()}`);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [siteId]);
  return url;
}

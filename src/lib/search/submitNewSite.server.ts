import { googleConfigured } from "./google.server";
import { indexNowKey } from "./indexNow.server";
import { refreshSite } from "./searchIndex.server";
import { supabaseService } from "@/lib/supabase/admin.server";

/** Upper bound so a slow search engine never holds the signup function open. */
const SUBMIT_TIMEOUT_MS = 8_000;

/**
 * Submit a just-published site to the configured search engines: its sitemap to Google Search Console
 * (subdomains sit under the platform's domain property, so no verification wait) and its URLs to IndexNow.
 * Never throws; the daily search cron retries anything this misses.
 */
export async function submitNewSite(siteId: string): Promise<void> {
  const google = googleConfigured();
  if (!google && !indexNowKey()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      refreshSite(supabaseService(), siteId, { google }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), SUBMIT_TIMEOUT_MS); }),
    ]);
  } catch (err) {
    console.error("[search] new-site submit failed", { site_id: siteId, error: err instanceof Error ? err.message : "error" });
  } finally {
    clearTimeout(timer);
  }
}

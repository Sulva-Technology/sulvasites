import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { validatePageData, type PageData, type PageKey } from "@/lib/pageSchema";
import { publishExtraPage } from "@/lib/extraPages";
import { notifySearchEngines } from "@/lib/search/notifyClient";
import { carryToOtherPages, liveData, loadSitePages, type Carried } from "@/lib/sitePages";

type PublishablePageKey = "home" | "about" | "contact";

export async function publishPage(pageId: string, pageDraft: PageData, revision: string) {
  const valid = validatePageData(pageDraft);
  if (!valid.ok) throw new Error(valid.error ?? "Invalid page JSON structure.");

  // Ensure client is fully authenticated before making database call
  const supabase = await getAuthenticatedClient();

  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from("pages")
    .update({ status: "published", data: pageDraft, published_at: now })
    .eq("id", pageId)
    .eq("updated_at", revision)
    .select("status, published_at, updated_at, site_id")
    .single();

  if (error) throw error;
  notifySearchEngines((data as { site_id: string }).site_id);
  return data as { status: string; published_at: string | null; updated_at: string };
}

// We set published_at = NULL on unpublish to make it unambiguous for the public
// frontend: if status != 'published', there is no active published timestamp.
export async function unpublishPage(pageId: string) {
  // Ensure client is fully authenticated before making database call
  const supabase = await getAuthenticatedClient();

  const { data, error } = await supabase
    .from("pages")
    .update({ status: "draft", published_at: null })
    .eq("id", pageId)
    .select("status, published_at, updated_at")
    .single();

  if (error) throw error;
  return data as { status: string; published_at: string | null; updated_at: string };
}

export async function savePageDraft(pageId: string, data: PageData, revision: string, extra = false): Promise<string> {
  const valid = validatePageData(data);
  if (!valid.ok) throw new Error(valid.error ?? "Invalid page data.");

  const supabase = await getAuthenticatedClient();
  const { data: savedRevision, error } = await supabase.rpc("save_page_draft", {
    p_page_id: pageId,
    p_extra: extra,
    p_revision: revision,
    p_data: data,
  });
  if (error) throw error;
  if (typeof savedRevision !== "string") throw new Error("No saved draft revision was returned.");
  return savedRevision;
}

/** A page open in an editor. `shown` is its content as last loaded or saved, which edits are compared with. */
export type OpenPage = { id: string; siteId: string; extra: boolean; revision: string; shown: PageData };

/** Saves edits without publishing them, and makes the same change to shared content on the other pages' drafts. */
export async function savePageEverywhere(page: OpenPage, next: PageData): Promise<{ revision: string; carried: Carried }> {
  const revision = await savePageDraft(page.id, next, page.revision, page.extra);
  const change = { before: page.shown, after: next };
  return { revision, carried: await carryToOtherPages(await getAuthenticatedClient(), page.siteId, page.id, { draft: change }) };
}

/** Publishes a page, and makes its changes to shared content live on the other pages too. */
export async function publishPageEverywhere(page: OpenPage, next: PageData) {
  const db = await getAuthenticatedClient();
  const all = await loadSitePages(db, page.siteId);
  const row = all.find((p) => p.id === page.id);
  const updated = page.extra ? await publishExtraPage(page.id, next, page.revision) : await publishPage(page.id, next, page.revision);
  const carried = await carryToOtherPages(db, page.siteId, page.id, {
    draft: { before: page.shown, after: next },
    live: { before: row?.status === "published" ? liveData(row, all) : page.shown, after: next },
  });
  return { status: updated.status, published_at: updated.published_at, revision: updated.updated_at, carried };
}

/** "Also changed on: work, about." for the message after saving. Empty when nothing else changed. */
export function carriedNote({ updated, failed }: Carried): string {
  const list = (keys: string[]) => [...new Set(keys)].map((k) => k.replace(/-/g, " ")).join(", ");
  return [
    updated.length ? `Also changed on: ${list(updated)}.` : "",
    failed.length ? `Could not change: ${list(failed)}. Open that page to change it there.` : "",
  ].filter(Boolean).join(" ");
}

export type CoreDraftRow = { id: string; key: PageKey; data: unknown; updated_at: string };

export async function loadCoreDrafts(siteId: string): Promise<CoreDraftRow[]> {
  const supabase = await getAuthenticatedClient();
  const { data, error } = await supabase.from("pages")
    .select("id, key, data, updated_at, draft:pages_drafts(data)")
    .eq("site_id", siteId).in("key", ["home", "about", "contact"]);
  if (error) throw error;
  return ((data ?? []) as unknown as Array<CoreDraftRow & { draft: { data: unknown } | null }>)
    .map(({ draft, ...page }) => ({ ...page, data: draft?.data ?? page.data }));
}

type SitePublication = {
  pages: Array<{ id: string; key: PublishablePageKey; status: string; published_at: string | null }>;
  site: { status: string; updated_at: string };
  extraPagesPublished: number;
};

async function setSitePublication(siteId: string, publish: boolean): Promise<SitePublication> {
  const supabase = await getAuthenticatedClient();
  const { data, error } = await supabase.rpc("set_site_publication", { p_site: siteId, p_publish: publish });
  if (error) throw error;
  if (publish) notifySearchEngines(siteId);
  return data as SitePublication;
}

export function publishSite(siteId: string) {
  return setSitePublication(siteId, true);
}

export function unpublishSite(siteId: string) {
  return setSitePublication(siteId, false);
}


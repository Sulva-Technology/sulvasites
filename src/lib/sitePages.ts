// A site's pages as one set, so a change to shared content (see sharedContent.ts) reaches every page
// that shows it. Works with the signed-in user's client (RLS applies) or a service client.
import type { SupabaseClient } from "@supabase/supabase-js";

import { validatePageData, type PageData } from "@/lib/pageSchema";
import { carryChanges, fillFromSite, sameData } from "@/lib/sharedContent";

export type PageTable = "pages" | "extra_pages";
export type SitePage = {
  id: string;
  key: string;
  table: PageTable;
  status: string;
  revision: string;
  /** What visitors get once published. */
  live: PageData;
  /** Saved edits that are not published yet. */
  draft: PageData | null;
};

const CORE = ["home", "about", "contact"];

const usable = (v: unknown): PageData =>
  validatePageData(v).ok ? (v as PageData) : { seo: { title: "", description: "" }, sections: [] };

/** Core pages first, then extra pages by key: the order lists are borrowed in, on the site and in the editors. */
export function byPageOrder(a: { key: string; table?: PageTable }, b: { key: string; table?: PageTable }): number {
  const rank = (p: { key: string; table?: PageTable }) => {
    const i = p.table === "extra_pages" ? -1 : CORE.indexOf(p.key);
    return i < 0 ? CORE.length : i;
  };
  return rank(a) - rank(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export async function loadSitePages(db: SupabaseClient, siteId: string): Promise<SitePage[]> {
  const read = async (table: PageTable) => {
    const { data, error } = await db
      .from(table)
      .select(`id, key, status, data, updated_at, draft:${table}_drafts(data)`)
      .eq("site_id", siteId);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Array<{ id: string; key: string; status: string; data: unknown; updated_at: string; draft: { data: unknown } | null }>;
    return rows.map((r): SitePage => ({
      id: r.id, key: r.key, table, status: r.status, revision: r.updated_at,
      live: usable(r.data), draft: r.draft ? usable(r.draft.data) : null,
    }));
  };
  const [core, extra] = await Promise.all([read("pages"), read("extra_pages")]);
  return [...core.filter((p) => CORE.includes(p.key)), ...extra].sort(byPageOrder);
}

/** A page as its editor should show it: saved edits if any, with empty shared lists filled in. */
export function editorData(page: SitePage, all: SitePage[], data: PageData = page.draft ?? page.live): PageData {
  return fillFromSite(data, all.filter((p) => p.id !== page.id).map((p) => p.draft ?? p.live), { home: page.table === "pages" && page.key === "home" });
}

/** A page as visitors get it, filled from the other published pages. */
export function liveData(page: SitePage, all: SitePage[]): PageData {
  const others = all.filter((p) => p.id !== page.id && p.status === "published").map((p) => p.live);
  return fillFromSite(page.live, others, { home: page.table === "pages" && page.key === "home" });
}

/** The other pages' content as their editors show it, for filling lists left empty on one page. */
export async function loadOtherPages(db: SupabaseClient, siteId: string, pageId: string): Promise<PageData[]> {
  return (await loadSitePages(db, siteId)).filter((p) => p.id !== pageId).map((p) => p.draft ?? p.live);
}

export type Carried = { updated: string[]; failed: string[] };

type Change = { before: PageData; after: PageData };

/**
 * Makes one page's change on the others. `live` changes go to published pages at once; `draft` changes wait
 * with each page's saved edits. Each page is written only if nobody changed it meanwhile (one retry), and
 * other unpublished edits on it stay unpublished.
 */
export async function carryToOtherPages(
  db: SupabaseClient,
  siteId: string,
  sourceId: string,
  change: { draft: Change; live?: Change },
): Promise<Carried> {
  const done: Carried = { updated: [], failed: [] };
  let todo: string[] | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let pages: SitePage[];
    try {
      pages = (await loadSitePages(db, siteId)).filter((p) => p.id !== sourceId && (!todo || todo.includes(p.id)));
    } catch {
      return { ...done, failed: done.failed.length ? done.failed : ["other pages"] };
    }
    const missed: SitePage[] = [];
    for (const p of pages) {
      const result = await carryOne(db, siteId, p, change).catch(() => "missed" as const);
      if (result === "written") done.updated.push(p.key);
      else if (result === "missed") missed.push(p);
    }
    if (!missed.length) return done;
    todo = missed.map((p) => p.id);
    if (attempt === 1) done.failed = missed.map((p) => p.key);
  }
  return done;
}

async function carryOne(db: SupabaseClient, siteId: string, p: SitePage, change: { draft: Change; live?: Change }): Promise<"same" | "written" | "missed"> {
  const { live, draft } = change;
  // A page that is not published has no visitors to surprise, so its own content is changed directly.
  const direct = live ?? (p.status !== "published" && !p.draft ? draft : null);
  const nextLive = direct ? carryChanges(direct.before, direct.after, p.live) : p.live;
  let nextDraft = p.draft ? carryChanges(draft.before, draft.after, p.draft) : null;
  if (!p.draft && !direct) {
    const made = carryChanges(draft.before, draft.after, p.live);
    nextDraft = made === p.live ? null : made;
  }
  const liveChanged = nextLive !== p.live;
  const draftChanged = nextDraft !== p.draft;
  if (!liveChanged && !draftChanged) return "same";

  // The row is claimed by its revision first. published_at is left alone: changing it clears saved edits.
  const patch = liveChanged ? { data: nextLive } : { updated_at: new Date().toISOString() };
  const { data, error } = await db.from(p.table).update(patch).eq("id", p.id).eq("site_id", siteId).eq("updated_at", p.revision).select("id");
  if (error || !data?.length) return "missed";
  if (draftChanged && nextDraft) {
    const drafts = db.from(`${p.table}_drafts`);
    const { error: draftError } = p.draft && sameData(nextDraft, nextLive)
      ? await drafts.delete().eq("page_id", p.id)
      : await drafts.upsert({ page_id: p.id, data: nextDraft }, { onConflict: "page_id" });
    if (draftError) return "missed";
  }
  return "written";
}

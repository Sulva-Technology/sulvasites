"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getPublicAssetUrl } from "@/lib/assets";
import { loadBookingConfig, type BookingConfig } from "@/lib/booking/config";
import { kindsForTemplate, type SectionTarget } from "@/lib/businessData/kinds";
import type { BusinessItemRow } from "@/lib/businessData/types";
import { splitEvents, type SiteEvent } from "@/lib/events/core";
import { readSiteEvents } from "@/lib/events/read";
import { publishExtraPage } from "@/lib/extraPages";
import { editPage, type LivePage } from "@/lib/liveEditor";
import { navPagesFrom } from "@/lib/navPages";
import type { PageData } from "@/lib/pageSchema";
import { publishPage, savePageDraft } from "@/lib/publishing";
import { fillFromSite, sameData } from "@/lib/sharedContent";
import { loadSitePages, type SitePage } from "@/lib/sitePages";
import { resolveSiteById, type PreviewSiteData } from "@/lib/siteResolver";
import { getAuthenticatedClient } from "@/lib/supabase/browser";
import { formatSupabaseError } from "@/lib/supabase/formatError";
import type { NavPage } from "@/templates/registry";

export type EditorPage = SitePage & LivePage & {
  /** As last saved. */
  saved: PageData;
  /** As visitors see it now. */
  published: PageData;
};

export type SaveState = { kind: "saved" | "dirty" | "saving" } | { kind: "error"; message: string };

const SAVE_AFTER_MS = 1200;
const HISTORY_MAX = 60;
const message = (e: unknown) => formatSupabaseError(e) ?? "Something went wrong.";
const isDirty = (p: EditorPage) => !sameData(p.data, p.saved);

function toEditorPages(all: SitePage[]): EditorPage[] {
  const isHome = (p: SitePage) => p.table === "pages" && p.key === "home";
  const fill = (p: SitePage, of: (p: SitePage) => PageData) =>
    fillFromSite(of(p), all.filter((o) => o.id !== p.id).map(of), { home: isHome(p) });
  return all.map((p) => {
    const data = fill(p, (x) => x.draft ?? x.live);
    return { ...p, home: isHome(p), data, saved: data, published: fill(p, (x) => x.live) };
  });
}

/** Everything the live editor shows and changes: pages with autosaved drafts, business items and the profile. */
export function useLiveSite(siteId: string, tryTemplate: string | null) {
  const [site, setSite] = useState<PreviewSiteData | null>(null);
  const [pages, setPages] = useState<EditorPage[]>([]);
  const [items, setItems] = useState<BusinessItemRow[]>([]);
  const [hidden, setHidden] = useState<SectionTarget[]>([]);
  const [extras, setExtras] = useState<{ blog: boolean; booking: boolean; events: boolean; order: string[] | null }>({ blog: false, booking: false, events: false, order: null });
  const [blocks, setBlocks] = useState<{ events: SiteEvent[]; booking: BookingConfig | null }>({ events: [], booking: null });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [canUndo, setCanUndo] = useState(false);

  // Saving runs outside React's render cycle, so it reads the pages from here.
  const live = useRef<EditorPage[]>([]);
  const history = useRef<Array<Map<string, PageData>>>([]);
  const lastTag = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<void> | null>(null);

  const put = useCallback((next: EditorPage[]) => {
    live.current = next;
    setPages(next);
  }, []);

  const loadBusiness = useCallback(async (templateKey: string) => {
    const db = await getAuthenticatedClient();
    const kinds = kindsForTemplate(templateKey);
    const [rows, off] = await Promise.all([
      kinds.length
        ? db.from("business_items").select("id, site_id, kind, position, name, price_kobo, data, active, created_at").eq("site_id", siteId).in("kind", kinds).eq("active", true)
        : null,
      db.from("hidden_business_sections").select("section").eq("site_id", siteId),
    ]);
    // Without the business tables the pages simply show their own content, as on the live site.
    setItems(((rows?.data ?? []) as BusinessItemRow[]).filter((r) => r.data && typeof r.data === "object"));
    setHidden((off.data ?? []).map((r) => (r as { section: SectionTarget }).section));
  }, [siteId]);

  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const db = await getAuthenticatedClient();
        const [data, all, colors, posts, booking, menu, events] = await Promise.all([
          resolveSiteById(siteId),
          loadSitePages(db, siteId),
          db.from("business_profiles").select("brand_colors, theme_colors").eq("site_id", siteId).maybeSingle(),
          db.from("blog_posts").select("id").eq("site_id", siteId).eq("status", "published").lte("published_at", new Date().toISOString()).limit(1),
          loadBookingConfig(db, siteId),
          db.from("sites").select("nav_order").eq("id", siteId).maybeSingle(),
          readSiteEvents(db, siteId),
        ]);
        if (!on) return;
        if (!data) return setLoadError("Site not found, or you do not have access to it.");
        const templateKey = tryTemplate ?? data.site.template_key;
        await loadBusiness(templateKey);
        if (!on) return;
        setExtras({ blog: !!posts.data?.length, booking: !!booking, events: !!events?.length, order: (menu.data as { nav_order: string[] | null } | null)?.nav_order ?? null });
        setBlocks({ events: splitEvents(events ?? [], Date.now()).upcoming, booking });
        setSite({ ...data, site: { ...data.site, template_key: templateKey }, profile: { ...data.profile, ...(colors.data ?? {}) } });
        put(toEditorPages(all));
      } catch (e) {
        if (on) setLoadError(message(e));
      }
    })();
    return () => {
      on = false;
    };
  }, [siteId, tryTemplate, loadBusiness, put]);

  /** Saves every changed page as a draft. Edits made meanwhile are picked up before it finishes. */
  const saveNow = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    running.current ??= (async () => {
      setSave({ kind: "saving" });
      try {
        for (let page = live.current.find(isDirty); page; page = live.current.find(isDirty)) {
          const { id, data, revision, table } = page;
          const next = await savePageDraft(id, data, revision, table === "extra_pages");
          put(live.current.map((p) => (p.id === id ? { ...p, saved: data, draft: data, revision: next } : p)));
        }
        setSave({ kind: "saved" });
      } catch (e) {
        setSave({ kind: "error", message: message(e) });
        throw e;
      } finally {
        running.current = null;
      }
    })();
    return running.current;
  }, [put]);

  useEffect(() => () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    if (live.current.some(isDirty)) void saveNow().catch(() => undefined);
  }, [saveNow]);

  const queueSave = useCallback(() => {
    if (!live.current.some(isDirty)) return setSave({ kind: "saved" });
    setSave((s) => (s.kind === "saving" ? s : { kind: "dirty" }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow().catch(() => undefined), SAVE_AFTER_MS);
  }, [saveNow]);

  /** Applies a change to the pages. Changes with the same tag (typing in one form) undo as one step. */
  const change = useCallback((fn: (pages: EditorPage[]) => EditorPage[], tag: string | null = null) => {
    const before = live.current;
    const next = fn(before);
    if (next === before || next.every((p, i) => p === before[i])) return;
    if (!tag || tag !== lastTag.current) {
      history.current = [...history.current, new Map(before.map((p) => [p.id, p.data]))].slice(-HISTORY_MAX);
      setCanUndo(true);
    }
    lastTag.current = tag;
    put(next);
    queueSave();
  }, [put, queueSave]);

  const setPage = useCallback((id: string, data: PageData, tag: string | null = null) => {
    change((all) => editPage(all, id, data), tag);
  }, [change]);

  const undo = useCallback(() => {
    const back = history.current.pop();
    if (!back) return;
    setCanUndo(history.current.length > 0);
    lastTag.current = null;
    put(live.current.map((p) => ({ ...p, data: back.get(p.id) ?? p.data })));
    queueSave();
  }, [put, queueSave]);

  /** Publishes the given pages. Returns what went wrong, by page, or an empty list. */
  const publish = useCallback(async (ids: string[]): Promise<string[]> => {
    await saveNow();
    const problems: string[] = [];
    for (const id of ids) {
      const p = live.current.find((x) => x.id === id);
      if (!p) continue;
      const { data } = p;
      try {
        const done = p.table === "extra_pages" ? await publishExtraPage(id, data, p.revision) : await publishPage(id, data, p.revision);
        put(live.current.map((x) => (x.id === id ? { ...x, status: "published", live: data, published: data, saved: data, draft: null, revision: done.updated_at } : x)));
      } catch (e) {
        problems.push(`${p.key}: ${message(e)}`);
      }
    }
    return problems;
  }, [put, saveNow]);

  const updateProfile = useCallback(async (field: string, value: unknown) => {
    if (field === "business_name" && !String(value ?? "").trim()) throw new Error("Your business name can't be empty.");
    const db = await getAuthenticatedClient();
    const { data, error } = await db.from("business_profiles").update({ [field]: value }).eq("site_id", siteId).select("site_id");
    if (error || !data?.length) throw new Error(error ? message(error) : "You can't change this.");
    setSite((s) => s && { ...s, profile: { ...s.profile, [field]: value } });
  }, [siteId]);

  const setLogoPath = useCallback((path: string) => setSite((s) => s && { ...s, profile: { ...s.profile, logo_path: path } }), []);

  const updateRow = useCallback(async (id: string, patch: { name?: string; data?: Record<string, unknown> }) => {
    const db = await getAuthenticatedClient();
    const { data, error } = await db.from("business_items").update(patch).eq("id", id).eq("site_id", siteId).select("id");
    if (error?.code === "23514") throw new Error("That is too long for this item. Try something shorter.");
    if (error || !data?.length) throw new Error(error ? message(error) : "This item no longer exists. Reload the page.");
    setItems((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, [siteId]);

  const templateKey = site?.site.template_key ?? "";
  const navPages = useMemo<NavPage[]>(
    () => navPagesFrom(templateKey, pages.filter((p) => p.table === "extra_pages" && p.status === "published").map((p) => p.key), extras, extras.order),
    [templateKey, pages, extras],
  );
  const logoUrl = site?.profile.logo_path ? getPublicAssetUrl(site.profile.logo_path) : null;
  /** Pages with changes visitors cannot see yet. */
  const pending = useMemo(() => pages.filter((p) => p.status !== "published" || !sameData(p.data, p.published)), [pages]);

  return {
    site, pages, items, hidden, blocks, navPages, logoUrl, pending, loadError, save, canUndo, dirty: pages.some(isDirty),
    change, setPage, undo, saveNow, publish, updateProfile, setLogoPath, updateRow, loadBusiness,
  };
}

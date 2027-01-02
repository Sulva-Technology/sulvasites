"use client";

import Link from "next/link";
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ComponentType, type MouseEvent } from "react";

import BusinessManager from "@/components/business/BusinessManager";
import { InlineEditorProvider } from "@/components/inline-editor/InlineEditorContext";
import { SiteBlocksProvider } from "@/templates/shared/blocks/SiteBlocks";
import ImageField, { SiteImageProvider } from "@/components/page-editor/ImageField";
import SectionEditor from "@/components/page-editor/SectionEditor";
import { btnCls, btnGhostCls, Notice } from "@/components/shop-admin/common";
import { useUnsavedPageGuard } from "@/components/site-editor/useUnsavedPageGuard";
import { SITE_IMAGE_TYPES, uploadLogo } from "@/lib/assets";
import type { SectionTarget } from "@/lib/businessData/kinds";
import { planBusinessData } from "@/lib/businessData/merge";
import {
  addSection, displayPage, moveSection, pictureTarget, removeSection, replaceGalleryPhoto, replaceSection, rowPatch, rowPhotoPatch,
  setPagePicture, storeEdit, type PictureTarget,
} from "@/lib/liveEditor";
import { storedUrl } from "@/lib/media";
import { defaultSection, isPageKey, type PageData, type Section, type SectionImage } from "@/lib/pageSchema";
import { formatSupabaseError } from "@/lib/supabase/formatError";
import { templateIsBlogFirst, templateSupportsShop } from "@/templates/meta";
import { labelForPageKey } from "@/templates/pagePresets";
import { getTemplate } from "@/templates/registry";
import { hasItemPictures, hasSectionPicture, sectionPlace } from "@/templates/shared/photos";
import { panelEntries } from "@/templates/shared/workPanel";
import Sheet from "./Sheet";
import { bookingHref, isBookingLabel } from "@/lib/booking/links";
import { useLiveSite, type EditorPage, type SaveState } from "./useLiveSite";

const SECTION_NAMES: Record<Section["type"], string> = {
  hero: "Banner", services: "Services", richtext: "Text", values: "Why choose us", contact_card: "Contact", backed_by: "Logos",
  use_cases: "Projects", gallery: "Photos", testimonials: "Reviews", faq: "Questions", team: "Team",
  events: "Upcoming events", booking: "Book now",
};
const ADDABLE = Object.keys(SECTION_NAMES) as Array<Section["type"]>;
const EMPTY: PageData = { seo: { title: "", description: "" }, sections: [] };

type Panel =
  | { kind: "details" | "add" | "publish" }
  | { kind: "picture"; target: PictureTarget; url: string; alt: string };

export type LiveToolsContext = {
  siteId: string;
  templateKey: string;
  logoUrl: string | null;
  /** The design's root element, for tools that try colours on it. */
  getRoot: () => HTMLElement | null;
  /** Changes when the design is drawn from scratch and colours must be put back. */
  drawn: string;
};

const pill = "whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-koi-orange disabled:opacity-50";
const darkPill = `${pill} text-white ring-1 ring-white/25 hover:bg-white/15`;
const barBtn = "rounded-full px-2.5 sm:px-3 py-2 text-sm font-medium text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-koi-orange disabled:opacity-35";

function saveLabel(s: SaveState): string {
  if (s.kind === "saving") return "Saving…";
  if (s.kind === "dirty") return "Editing…";
  return s.kind === "error" ? "Not saved" : "All changes saved";
}

/** The website itself, with every text and picture editable where it stands. Used by owners and by Sulvatech admins. */
export default function LiveEditor({
  siteId, backHref, businessPath, pagePath, Tools, tryTemplate = null, startPage = null,
}: {
  siteId: string;
  backHref: string;
  /** Where the Business lists live, for links inside them. */
  businessPath: string;
  /** The form editor of a page (search title, raw settings). */
  pagePath: (page: { key: string; extra: boolean }) => string;
  Tools?: ComponentType<LiveToolsContext>;
  /** Shows the site in another design. Nothing can be edited or saved meanwhile. */
  tryTemplate?: string | null;
  /** Key of the page to open first; home when missing or unknown. */
  startPage?: string | null;
}) {
  const live = useLiveSite(siteId, tryTemplate);
  const { site, pages, items, hidden, blocks, navPages, logoUrl, pending, change, setPage, updateRow, updateProfile, loadBusiness } = live;
  const [pageId, setPageId] = useState<string | null>(null);
  const [editing, setEditing] = useState(!tryTemplate);
  const [selected, setSelected] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useUnsavedPageGuard(live.dirty);

  const say = useCallback((text: string, bad = false) => setToast({ text, bad }), []);
  const fail = useCallback((e: unknown) => say(e instanceof Error ? e.message : (formatSupabaseError(e) ?? "Something went wrong."), true), [say]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 8000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const page: EditorPage | undefined = pages.find((p) => (pageId ? p.id === pageId : p.key === startPage)) ?? pages[0];
  const templateKey = site?.site.template_key ?? "";
  const mergeOpts = useMemo(() => ({ templateKey, hiddenSections: hidden, homeTeaser: navPages.length > 0 }), [templateKey, hidden, navPages.length]);
  const show = useCallback(
    (p: EditorPage) => displayPage(p.data, items, { ...mergeOpts, pageKey: p.table === "pages" ? p.key : null }),
    [items, mergeOpts],
  );
  const shown = useMemo(() => (page ? show(page) : { page: EMPTY, index: [] }), [page, show]);
  const corePages = useMemo(() => {
    const core = (key: "home" | "about" | "contact") => {
      const p = pages.find((x) => x.table === "pages" && x.key === key);
      return p ? show(p).page : EMPTY;
    };
    return { home: core("home"), about: core("about"), contact: core("contact") };
  }, [pages, show]);
  const plan = useMemo(() => planBusinessData(items, templateKey, hidden), [items, templateKey, hidden]);

  const at = selected === null ? undefined : shown.index[selected];
  const section = at === undefined ? undefined : page?.data.sections[at];
  const place = sectionPlace(page?.key ?? "", page?.table === "extra_pages", selected ?? 0);
  const rows = section ? plan.rows[section.type as SectionTarget] : undefined;

  if (live.loadError) {
    return <div className="mx-auto max-w-md p-8 font-sans"><Notice kind="error">{live.loadError}</Notice><Link href={backHref} className="mt-4 inline-block text-sm underline">Back</Link></div>;
  }
  if (!site || !page) return <div className="p-8 text-center font-sans text-sm text-koi-ink/60">Opening your website…</div>;

  const Template = getTemplate(templateKey);
  const nameOf = (p: EditorPage) => (p.table === "pages" ? p.key.replace(/^\w/, (c) => c.toUpperCase()) : labelForPageKey(templateKey, p.key));

  function openPage(id: string) {
    setPageId(id);
    setSelected(null);
    setPanel(null);
    scroller.current?.scrollTo(0, 0);
  }

  // ---------- text ----------

  function onSectionEdit(shownIndex: number, next: Section) {
    const i = shown.index[shownIndex];
    const stored = i === undefined ? undefined : page!.data.sections[i];
    const was = shown.page.sections[shownIndex];
    if (i === undefined || !stored || !was) return;
    const type = stored.type as SectionTarget;
    const own = plan.rows[type];
    const edit = storeEdit(stored, was, next, !!own);
    setPage(page!.id, replaceSection(page!.data, i, edit.section));
    for (const { item, patch } of edit.items) {
      const row = own?.[item];
      const save = row && rowPatch(row, type, patch);
      if (!save) {
        setSelected(shownIndex);
        setPanel({ kind: "details" });
        say("The price and details on that line are changed here.");
      } else void updateRow(row.id, save).then(() => say("Changed on your website."), fail);
    }
  }

  // ---------- taps on the page ----------

  function onLink(e: MouseEvent, link: HTMLAnchorElement) {
    const href = link.getAttribute("href") ?? "";
    if (isBookingLabel(link.textContent) && link.target !== "_blank" && !/^[a-z]+:/i.test(href) && bookingHref("", navPages)) {
      e.preventDefault();
      return say("This button opens your Book page on your live website.");
    }
    if (href.startsWith("#")) return;
    e.preventDefault();
    const [path = ""] = href.split(/[?#]/);
    const to = pages.find((p) => (p.table === "extra_pages" ? path === `/p/${p.key}` : p.key === "home" ? path === "/" : path === `/${p.key}`));
    if (to) openPage(to.id);
    else say(link.target === "_blank" || /^(https?:|mailto:|tel:)/.test(href) ? "This link works on your live website." : "Your shop, blog and booking pages open on your live website.");
  }

  const pictureContext = (index: number | null) => ({
    templateKey, place: sectionPlace(page!.key, page!.table === "extra_pages", index ?? 0), logoUrl, pages, shown: shown.page, index: shown.index, items, hidden,
  });

  function onTap(e: MouseEvent<HTMLDivElement>) {
    const el = e.target as HTMLElement;
    const link = el.closest<HTMLAnchorElement>("a[href]");
    if (!editing) return void (link && onLink(e, link));

    const box = el.closest<HTMLElement>("[data-section-index]");
    const index = box ? Number(box.dataset.sectionIndex) : null;
    if (index !== null) setSelected(index);
    if (el.closest("[data-inline-edit]")) {
      if (link || el.closest("button, label, summary")) e.preventDefault();
      return;
    }
    if (el.closest("button, input, select, textarea, label, summary")) return;

    const cover = index === null ? null : el.closest<HTMLElement>("[data-item-photo], [data-panel-photo]");
    const picture = cover ? cover.querySelector("img, video") : pictureAt(e, el, box ?? e.currentTarget);
    const hit = cover ?? picture;
    if (link && !(hit && link.contains(hit))) return onLink(e, link);
    if (link) e.preventDefault();
    if (cover) {
      const src = storedUrl(picture?.getAttribute("src") ?? "");
      const { itemPhoto, panelPhoto } = cover.dataset;
      const target = pictureTarget({ url: src, shownIndex: index, nth: 0, count: 1, ...(panelPhoto === undefined ? { item: Number(itemPhoto) } : { panel: panelPhoto }) }, pictureContext(index));
      if (!target && panelPhoto !== undefined) return say("Add your services or projects to the page first. Each one gets its own tab here.");
      // The panel fills a name without a picture from the gallery; that photo is not this name's own.
      const url = panelPhoto === undefined || panelEntries([shown.page, ...Object.values(corePages)]).some((x) => x.title === panelPhoto && x.photoUrl === src) ? src : "";
      // Sample cards stand in for an empty list: the form is where the first one is added.
      setPanel(target ? { kind: "picture", target, url, alt: "" } : { kind: "details" });
      return;
    }
    if (!picture) return;
    const all = [...(box ?? e.currentTarget).querySelectorAll("img, video")];
    const url = storedUrl(picture.getAttribute("src") ?? "");
    if (!url || url.startsWith("data:")) return;
    const target = pictureTarget(
      { url, shownIndex: index, nth: all.indexOf(picture), count: all.length },
      pictureContext(index),
    );
    if (!target) return say("This picture is part of the design.");
    setPanel({ kind: "picture", target, url, alt: picture.getAttribute("alt") ?? "" });
  }

  function setPicture(url: string | null, alt: string) {
    if (panel?.kind !== "picture") return;
    const { target } = panel;
    if (target.kind === "gallery") {
      change((all) => replaceGalleryPhoto(all, target.url, url, alt));
      if (!url) return setPanel(null);
      setPanel({ ...panel, target: { ...target, url }, url });
    } else if (target.kind === "row") {
      const row = items.find((r) => r.id === target.rowId);
      const patch = row && rowPhotoPatch(row, url, panel.url);
      if (!patch) return;
      setPanel({ ...panel, url: url ?? "" });
      void updateRow(target.rowId, patch).then(() => say("Changed on your website."), fail);
    } else if (target.kind !== "logo") {
      const on = pages.find((p) => p.id === ("page" in target ? target.page : undefined)) ?? page!;
      setPage(on.id, setPagePicture(on.data, target, url, alt));
      setPanel({ ...panel, url: url ?? "" });
    }
  }

  function openSectionPicture() {
    if (at === undefined || !section) return;
    const image = (section as { image?: SectionImage }).image;
    setPanel({ kind: "picture", target: { kind: "section", section: at, label: section.type === "hero" ? "Main picture" : "Picture" }, url: image?.url ?? "", alt: image?.alt ?? "" });
  }

  // ---------- sections ----------

  function move(dir: -1 | 1) {
    const to = selected === null ? undefined : shown.index[selected + dir];
    if (at === undefined || to === undefined) return;
    setPage(page!.id, moveSection(page!.data, at, to));
    setSelected(selected! + dir);
  }

  function add(type: Section["type"]) {
    const place = at === undefined ? page!.data.sections.length : at + 1;
    const data = addSection(pages, page!.id, place, defaultSection(type));
    if (!data) return;
    setPage(page!.id, data);
    setPanel(null);
    const next = selected === null ? shown.index.length : selected + 1;
    setSelected(hidden.includes(type as SectionTarget) ? selected : next);
    if (hidden.includes(type as SectionTarget)) return say(`${SECTION_NAMES[type]} is hidden on your website. Turn it on under Business first.`);
    // After React has drawn it.
    setTimeout(() => scroller.current?.querySelector(`[data-section-index="${next}"] > *`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }

  function remove() {
    if (at === undefined || !section) return;
    setPage(page!.id, removeSection(page!.data, at));
    setSelected(null);
    say(`${SECTION_NAMES[section.type]} removed from this page. Use Undo to bring it back.`);
  }

  const drawn = `${templateKey}-${editing}`;
  const getRoot = () => scroller.current?.querySelector<HTMLElement>(`.template${templateKey.replace(/^t/, "")}`) ?? null;
  const notShown = [templateSupportsShop(templateKey) && "shop products", templateIsBlogFirst(templateKey) && "blog posts"].filter(Boolean).join(" and ");

  return (
    <SiteImageProvider siteId={siteId}>
      <div className="fixed inset-0 flex flex-col bg-koi-ink">
        <header className="relative z-[999] flex items-center gap-2 overflow-x-auto bg-koi-ink px-3 py-2 font-sans text-white">
          <Link href={backHref} aria-label="Back" className={darkPill}><span aria-hidden="true">←</span><span className="hidden sm:inline"> Back</span></Link>
          <select
            aria-label="Page"
            value={page.id}
            onChange={(e) => openPage(e.target.value)}
            className="min-w-24 flex-1 rounded-full bg-white px-3 py-1.5 text-base font-medium text-koi-ink sm:flex-none sm:text-sm"
          >
            {pages.map((p) => (
              <option key={p.id} value={p.id}>{nameOf(p)}{p.status === "published" ? "" : " (not published)"}</option>
            ))}
          </select>
          {tryTemplate ? (
            <span className="px-2 text-xs text-white/80">Preview only. Nothing has changed.</span>
          ) : (
            <>
              <button type="button" className={editing ? darkPill : `${pill} bg-koi-orange text-white`} onClick={() => { setEditing((v) => !v); setSelected(null); setPanel(null); }}>
                {editing ? "View" : "Edit"}
              </button>
              <button type="button" className={darkPill} disabled={!live.canUndo} onClick={live.undo}>Undo</button>
              <span role="status" className={`hidden whitespace-nowrap px-1 text-xs sm:inline ${live.save.kind === "error" ? "text-red-300" : "text-white/65"}`}>{saveLabel(live.save)}</span>
              {Tools ? <Tools siteId={siteId} templateKey={templateKey} logoUrl={logoUrl} getRoot={getRoot} drawn={drawn} /> : null}
              <button type="button" className={`${pill} ml-auto bg-koi-orange text-white hover:brightness-110`} disabled={!pending.length} onClick={() => setPanel({ kind: "publish" })}>
                {pending.length ? "Publish" : "Published"}
              </button>
            </>
          )}
        </header>

        {live.save.kind === "error" ? (
          <div role="alert" className="z-[999] flex flex-wrap items-center gap-2 bg-red-50 px-4 py-2 font-sans text-sm text-red-800">
            <span className="min-w-0 flex-1">Your last changes are not saved yet. {live.save.message}</span>
            <button type="button" className={btnGhostCls} onClick={() => void live.saveNow().catch(() => undefined)}>Try again</button>
          </div>
        ) : null}

        {/* The transform keeps a design's fixed header inside this area instead of under the editor's bar. */}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-white" style={{ transform: "translateZ(0)" }}>
          <div
            ref={scroller}
            data-page-scroller
            data-live-edit={editing || undefined}
            className="h-full scroll-pb-24 scroll-pt-24 overflow-y-auto"
            onClickCapture={onTap}
            onSubmitCapture={(e: FormEvent) => { e.preventDefault(); e.stopPropagation(); say("Forms work on your live website."); }}
          >
            {Template ? (
              <InlineEditorProvider
                key={drawn}
                value={{
                  enabled: editing,
                  pageKey: isPageKey(page.key) ? page.key : null,
                  pageData: shown.page,
                  selected,
                  updateSection: onSectionEdit,
                  updateSectionField: (i, field, value) => onSectionEdit(i, { ...shown.page.sections[i], [field]: value } as Section),
                  updateProfileField: (field, value) => void updateProfile(field, value).then(() => say("Changed on your website."), fail),
                }}
              >
                <SiteBlocksProvider value={{ templateKey, baseUrl: "", ...blocks }}>
                {createElement(Template, {
                  site: site.site,
                  profile: Tools && !tryTemplate ? { ...site.profile, brand_colors: null, theme_colors: null } : site.profile,
                  pages: corePages,
                  currentPage: page.table === "pages" && isPageKey(page.key) ? page.key : null,
                  baseUrl: "",
                  pageOverride: page.table === "extra_pages" ? shown.page : undefined,
                  navPages,
                  currentExtraKey: page.table === "extra_pages" ? page.key : null,
                })}
                </SiteBlocksProvider>
              </InlineEditorProvider>
            ) : (
              <p className="p-8 text-center font-sans text-sm">This design is not available.</p>
            )}
            {editing ? <div aria-hidden="true" className="h-20" /> : null}
          </div>
        </div>

        {toast ? (
          <div role={toast.bad ? "alert" : "status"} className={`fixed left-1/2 top-16 z-[1001] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl px-4 py-2.5 font-sans text-sm shadow-lg ${toast.bad ? "bg-red-50 text-red-800 ring-1 ring-red-200" : "bg-koi-ink text-white"}`}>
            {toast.text}
          </div>
        ) : null}

        {editing && !panel ? (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[999] flex justify-center px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] font-sans">
            <div className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-koi-ink p-1 text-white shadow-xl" role="toolbar" aria-label="Section">
              {section ? (
                <>
                  <span className="hidden whitespace-nowrap pl-3 pr-1 text-sm text-white/65 sm:inline">{SECTION_NAMES[section.type]}</span>
                  <button type="button" className={barBtn} onClick={() => setPanel({ kind: "details" })}>Edit</button>
                  {hasSectionPicture(templateKey, section.type, place) ? <button type="button" className={barBtn} onClick={openSectionPicture}>Picture</button>
                    : hasItemPictures(templateKey, section.type) ? <button type="button" className={barBtn} onClick={() => setPanel({ kind: "details" })}>Pictures</button> : null}
                  <button type="button" className={barBtn} aria-label="Move up" disabled={!selected} onClick={() => move(-1)}>↑</button>
                  <button type="button" className={barBtn} aria-label="Move down" disabled={selected === shown.index.length - 1} onClick={() => move(1)}>↓</button>
                  <button type="button" className={barBtn} onClick={() => setPanel({ kind: "add" })}>Add</button>
                  <button type="button" className={`${barBtn} text-red-300`} onClick={remove}>Remove</button>
                </>
              ) : (
                <>
                  <span className="whitespace-nowrap px-3 py-2 text-sm">Tap any text or picture to change it</span>
                  <button type="button" className={barBtn} onClick={() => setPanel({ kind: "add" })}>Add</button>
                </>
              )}
            </div>
          </div>
        ) : null}

        {panel?.kind === "details" && section && at !== undefined ? (
          <Sheet title={SECTION_NAMES[section.type]} onClose={() => { setPanel(null); if (rows) void loadBusiness(templateKey).catch(fail); }}>
            {rows ? (
              <BusinessManager siteId={siteId} basePath={businessPath} kind={rows[0]!.kind} templateKey={templateKey} />
            ) : (
              <SectionEditor section={section} place={place} onChange={(next) => setPage(page.id, replaceSection(page.data, at, next), `form:${page.id}:${at}`)} />
            )}
          </Sheet>
        ) : null}

        {panel?.kind === "add" ? (
          <Sheet title="Add a section" onClose={() => setPanel(null)}>
            <p className="text-sm text-koi-ink/65">{section ? `It goes below ${SECTION_NAMES[section.type]}.` : "It goes at the end of the page."} Anything already on your site, such as projects or reviews, is filled in for you.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {ADDABLE.map((type) => <button key={type} type="button" className={btnGhostCls} onClick={() => add(type)}>{SECTION_NAMES[type]}</button>)}
            </div>
          </Sheet>
        ) : null}

        {panel?.kind === "picture" ? (
          <Sheet title={panel.target.label} onClose={() => setPanel(null)}>
            {panel.target.kind === "logo" ? (
              <LogoField siteId={siteId} url={panel.url} onSaved={(path) => { live.setLogoPath(path); setPanel(null); say("New logo is on your website."); }} />
            ) : (
              <>
                <ImageField label={takesVideo(panel.target) ? "Photo or video" : "Picture"} video={takesVideo(panel.target)} value={panel.url} onChange={(url) => setPicture(url || null, "")} onPick={(url, alt) => setPicture(url, alt)} />
                <p className="mt-3 text-sm text-koi-ink/65">{pictureNote(panel.target)}</p>
              </>
            )}
          </Sheet>
        ) : null}

        {panel?.kind === "publish" ? (
          <PublishSheet
            pages={pending.map((p) => ({ id: p.id, name: nameOf(p), isNew: p.status !== "published" }))}
            siteIsLive={site.site.status === "published"}
            note={notShown ? `Your ${notShown} are not shown here. Change them from your dashboard.` : ""}
            formHref={pagePath({ key: page.key, extra: page.table === "extra_pages" })}
            onClose={() => setPanel(null)}
            onPublish={async (ids) => {
              const problems = await live.publish(ids);
              if (problems.length) return problems;
              setPanel(null);
              say(site.site.status === "published" ? "Published. Visitors see your changes now." : "Published.");
              return [];
            }}
          />
        ) : null}
      </div>
    </SiteImageProvider>
  );
}

/** The picture under a tap, also when a colour wash lies over it. Taps on plain text never count as the picture behind it. */
function pictureAt(e: MouseEvent, el: HTMLElement, scope: HTMLElement): Element | null {
  if (el.matches("img, video")) return el;
  if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim())) return null;
  return document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.matches("img, video") && scope.contains(x)) ?? null;
}

const takesVideo = (target: PictureTarget) => target.kind === "gallery" || ("video" in target && !!target.video);

function pictureNote(target: PictureTarget): string {
  if (target.kind === "gallery") return "This photo is in your gallery. Changing it here changes it everywhere it shows on your site.";
  if (target.kind === "row") return "This item comes from your Business list, so a new photo shows to visitors straight away.";
  return "Leave it empty and the design fills the space itself.";
}

function LogoField({ siteId, url, onSaved }: { siteId: string; url: string; onSaved: (path: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      onSaved((await uploadLogo(siteId, file)).path);
    } catch (e) {
      setError(formatSupabaseError(e) ?? "Upload failed.");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="Your logo" className="h-20 rounded bg-koi-paper object-contain p-2" /> : null}
      <label className={`${btnCls} inline-block cursor-pointer`}>
        {busy ? "Uploading…" : "Upload a new logo"}
        <input type="file" accept={SITE_IMAGE_TYPES.join(",")} className="sr-only" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} />
      </label>
      <p className="text-sm text-koi-ink/65">Your logo changes on every page straight away.</p>
      {error ? <Notice kind="error">{error}</Notice> : null}
    </div>
  );
}

function PublishSheet({ pages, siteIsLive, note, formHref, onClose, onPublish }: {
  pages: Array<{ id: string; name: string; isNew: boolean }>;
  siteIsLive: boolean;
  note: string;
  formHref: string;
  onClose: () => void;
  onPublish: (ids: string[]) => Promise<string[]>;
}) {
  // A page that was never published is only put online when it is ticked by hand.
  const [off, setOff] = useState(() => new Set(pages.filter((p) => p.isNew).map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const ids = pages.filter((p) => !off.has(p.id)).map((p) => p.id);
  return (
    <Sheet title="Publish your changes" onClose={onClose}>
      <p className="text-sm text-koi-ink/65">Visitors see these pages as they are here once you publish.</p>
      <ul className="mt-3 space-y-2">
        {pages.map((p) => (
          <li key={p.id}>
            <label className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm ring-1 ring-koi-ink/10">
              <input
                type="checkbox"
                checked={!off.has(p.id)}
                onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(p.id); else n.add(p.id); return n; })}
              />
              <span className="font-medium">{p.name}</span>
              {p.isNew ? <span className="text-xs text-koi-ink/55">Not on your website yet</span> : null}
            </label>
          </li>
        ))}
      </ul>
      {problems.length ? <div className="mt-3"><Notice kind="error">Not published: {problems.join(" ")}</Notice></div> : null}
      <button
        type="button"
        className={`${btnCls} mt-4 w-full`}
        disabled={busy || !ids.length}
        onClick={() => {
          setBusy(true);
          onPublish(ids).then(setProblems, (e: unknown) => setProblems([formatSupabaseError(e) ?? "Something went wrong."])).finally(() => setBusy(false));
        }}
      >
        {busy ? "Publishing…" : !ids.length ? "Tick a page to publish" : ids.length === 1 ? "Publish 1 page" : `Publish ${ids.length} pages`}
      </button>
      {siteIsLive ? null : <p className="mt-3 text-sm text-koi-ink/65">Your website itself is not live yet, so visitors see these pages once it is.</p>}
      {note ? <p className="mt-3 text-sm text-koi-ink/65">{note}</p> : null}
      <Link href={formHref} className="mt-3 inline-block text-sm text-koi-deep underline underline-offset-2">Google title and other page settings</Link>
    </Sheet>
  );
}

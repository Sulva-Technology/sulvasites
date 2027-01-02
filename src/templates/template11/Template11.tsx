"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import { getPublicAssetUrl } from "@/lib/assets";
import type { PageData, PageKey } from "@/lib/pageSchema";
import { useCart } from "@/lib/shop/useCart";
import { buildTemplateThemeStyle } from "@/lib/themeVars";
import { siteStartMode } from "@/lib/templateTheme";
import type { TemplateProps } from "@/templates/registry";
import { useColorMode } from "@/templates/shared/colorMode";
import TemplateFonts from "@/templates/shared/fonts";
import { sanitizeThemeStyle } from "@/templates/shared/theme";
import T11Footer from "./components/T11Footer";
import T11Header from "./components/T11Header";
import { collectHours, collectTitles, T11Provider } from "./ctx";
import T11Sections from "./sections/T11Sections";
import { photosOnly } from "@/lib/media";
import BagDrawer from "./tickets/BagDrawer";
import OnSale from "./tickets/OnSale";
import StickyBagBar from "./tickets/StickyBagBar";
import TicketViews from "./tickets/TicketViews";
import "./template11.css";

const FONTS =
  "https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=Unbounded:wght@400;500;600;700;800&display=swap";

function galleryPhotos(pages: Array<PageData | undefined>) {
  const seen = new Set<string>();
  const out: Array<{ url: string; alt: string }> = [];
  for (const page of pages) {
    for (const s of page?.sections ?? []) {
      if (s?.type !== "gallery") continue;
      for (const img of photosOnly(s.images)) {
        const url = img.url?.trim();
        if (url && !seen.has(url)) {
          seen.add(url);
          out.push({ url, alt: img.alt || "" });
        }
      }
    }
  }
  return out;
}

/** Template 11 — "Soirée": event planners, venues, caterers and celebrations, with event ticket sales. */
export default function Template11({
  site,
  profile,
  pages,
  currentPage = "home",
  baseUrl = "",
  pageOverride,
  navPages = [],
  currentExtraKey = null,
  slot,
  shop,
  shopView,
}: TemplateProps) {
  const editor = useInlineEditor();
  const rootRef = useRef<HTMLDivElement>(null);

  const logoUrl = profile.logo_path ? getPublicAssetUrl(profile.logo_path) : null;
  const effectivePage: PageKey = pageOverride ? "home" : (currentPage ?? "home");
  const navPage: PageKey | null = pageOverride || shopView ? null : (currentPage ?? "home");
  const pageData = pageOverride ?? pages[effectivePage];
  // Drop legacy text/background overrides that would be unreadable on this design.
  const themeStyle = sanitizeThemeStyle(
    buildTemplateThemeStyle(site.template_key, profile) as CSSProperties | undefined,
    "t11",
  );
  const motion = !editor?.enabled;

  const photos = useMemo(
    () => galleryPhotos([pageData, pages.home, pages.about, pages.contact]),
    [pageData, pages],
  );
  const hours = useMemo(
    () => collectHours(profile, [pages.contact, pages.home, pages.about, pageData]),
    [profile, pages, pageData],
  );
  const packages = useMemo(
    () => collectTitles([pageData, pages.home, pages.about, pages.contact], "services", 24),
    [pageData, pages],
  );
  const pageHasForm = !!pageData?.sections?.some((s) => s?.type === "contact_card" && s.showForm);
  const pageHasPackages = !!pageData?.sections?.some(
    (s) => s?.type === "services" && (editor?.enabled || s.items?.some((it) => it.title?.trim())),
  );
  const [mode, toggleMode] = useColorMode(siteStartMode(site.template_key, profile.theme_colors));
  const siteId = shop?.siteId ?? site.id;
  const cart = useCart(siteId);
  const [cartOpen, setCartOpen] = useState(false);
  const openCart = useCallback(() => setCartOpen(true), []);
  const closeCart = useCallback(() => setCartOpen(false), []);
  const [status, setStatus] = useState("");
  const announce = useCallback((message: string) => {
    // Clear first so repeating the same message is announced again.
    setStatus("");
    window.setTimeout(() => setStatus(message), 30);
  }, []);
  const shopViewKind = shopView?.kind ?? null;
  const pageKind: "home" | "about" | "contact" | "extra" | "tickets" = shopView
    ? "tickets"
    : currentExtraKey
    ? "extra"
    : effectivePage === "about" || effectivePage === "contact"
      ? effectivePage
      : "home";
  const pageLabel = navPages.find((p) => p.key === currentExtraKey)?.label || pageData?.seo?.title || "";
  const ctx = useMemo(
    () => ({
      baseUrl,
      navPages,
      photos,
      hours,
      packages,
      pageHasPackages,
      pageHasForm,
      profile,
      pageKind,
      pageLabel,
      mode,
      toggleMode,
      shop: shop ?? null,
      siteId,
      cart,
      cartOpen,
      openCart,
      closeCart,
      announce,
      shopViewKind,
    }),
    [
      baseUrl,
      navPages,
      photos,
      hours,
      packages,
      pageHasPackages,
      pageHasForm,
      profile,
      pageKind,
      pageLabel,
      mode,
      toggleMode,
      shop,
      siteId,
      cart,
      cartOpen,
      openCart,
      closeCart,
      announce,
      shopViewKind,
    ],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motion || typeof IntersectionObserver === "undefined") return;
    root.dataset.motion = "on";
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            (e.target as HTMLElement).dataset.visible = "true";
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    root.querySelectorAll(".t11-reveal").forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      delete root.dataset.motion;
    };
  }, [motion, pageData, shopView]);

  return (
    <T11Provider value={ctx}>
      <div ref={rootRef} className="template11" data-mode={mode} data-page={pageKind} style={themeStyle}>
        <TemplateFonts href={FONTS} />
        <T11Header logoUrl={logoUrl} currentPage={navPage} currentExtraKey={currentExtraKey} />
        <main>
          {shop && shopView ? (
            <TicketViews view={shopView} />
          ) : (
            <>
              <T11Sections pageData={pageData} />
              {pageKind === "home" && !editor?.enabled ? <OnSale /> : null}
            </>
          )}
          {slot}
        </main>
        <T11Footer logoUrl={logoUrl} />
        <p className="t11-sr" role="status" aria-live="polite" aria-atomic="true">
          {status}
        </p>
        {shop && !cartOpen ? <StickyBagBar /> : null}
        {shop && cartOpen ? <BagDrawer /> : null}
      </div>
    </T11Provider>
  );
}

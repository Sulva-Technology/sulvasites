"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import { getPublicAssetUrl } from "@/lib/assets";
import { photosOnly } from "@/lib/media";
import type { PageData, PageKey } from "@/lib/pageSchema";
import { useCart } from "@/lib/shop/useCart";
import type { ShopData, ShopView } from "@/lib/shop/types";
import { siteStartMode } from "@/lib/templateTheme";
import { buildTemplateThemeStyle } from "@/lib/themeVars";
import type { TemplateProps } from "@/templates/registry";
import { useColorMode } from "@/templates/shared/colorMode";
import TemplateFonts from "@/templates/shared/fonts";
import { ownImage } from "@/templates/shared/photos";
import { sanitizeThemeStyle } from "@/templates/shared/theme";
import { collectHours, GlassProvider } from "./ctx";
import type { GlassDesign } from "./design";
import { searchPrompt } from "./lib";
import Ambient from "./parts/Ambient";
import Footer from "./parts/Footer";
import Header from "./parts/Header";
import Sections from "./sections/Sections";
import CartDrawer from "./shop/CartDrawer";
import { findProductBySlug } from "./shop/helpers";
import ShopViews from "./shop/ShopViews";
import StickyCartBar from "./shop/StickyCartBar";
import { usePersonal } from "./shop/usePersonal";
import "./glass.css";

type Photo = { url: string; alt: string };

function galleryPhotos(pages: Array<PageData | undefined>): Photo[] {
  const seen = new Set<string>();
  const out: Photo[] = [];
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

/** Text sits on the glass panels here, not on the page, so the owner's text colour is checked against those. */
function readableStyle(style: CSSProperties | undefined, key: string): CSSProperties | undefined {
  const vars = style as Record<string, string> | undefined;
  const ink = vars?.[`--${key}-ink`];
  const surface = vars?.[`--${key}-surface`];
  if (!vars || (!ink && !surface)) return style;
  const probe = sanitizeThemeStyle({ ...(ink ? { [`--${key}-ink`]: ink } : {}), ...(surface ? { [`--${key}-bg`]: surface } : {}) } as CSSProperties, key);
  if (Object.keys(probe ?? {}).length > 0) return style;
  const out = { ...vars };
  for (const k of ["ink", "muted", "surface"]) delete out[`--${key}-${k}`];
  return out as CSSProperties;
}

/** The photo behind a storefront page: the product itself, else something from the category. */
function shopPhoto(shop: ShopData, view: ShopView): string | null {
  if (view.kind === "product") return findProductBySlug(shop, view.slug)?.images[0]?.url ?? null;
  if (view.kind !== "category") return null;
  const cat = shop.categories.find((c) => c.slug === view.slug);
  return shop.products.find((p) => p.categoryId === cat?.id && p.images[0])?.images[0]?.url ?? null;
}

/** The page every glass shop design is built on (t19 to t24). */
export default function GlassTemplate({
  design,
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
}: TemplateProps & { design: GlassDesign }) {
  const editor = useInlineEditor();
  const rootRef = useRef<HTMLDivElement>(null);

  const logoUrl = profile.logo_path ? getPublicAssetUrl(profile.logo_path) : null;
  const effectivePage: PageKey = pageOverride ? "home" : (currentPage ?? "home");
  const navPage: PageKey | null = pageOverride || shopView ? null : (currentPage ?? "home");
  const pageData = pageOverride ?? pages[effectivePage];
  const themeStyle = readableStyle(buildTemplateThemeStyle(site.template_key, profile) as CSSProperties | undefined, design.key);
  const motion = !editor?.enabled;

  const photos = useMemo(() => galleryPhotos([pageData, pages.home, pages.about, pages.contact]), [pageData, pages]);
  const hours = useMemo(() => collectHours(profile, [pages.contact, pages.home, pages.about, pageData]), [profile, pages, pageData]);
  const [mode, toggleMode] = useColorMode(siteStartMode(site.template_key, profile.theme_colors));

  const siteId = shop?.siteId ?? site.id;
  const cart = useCart(siteId);
  const personal = usePersonal(siteId);
  const searchLabel = useMemo(() => searchPrompt(shop), [shop]);
  const [query, setQuery] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const openCart = useCallback(() => setCartOpen(true), []);
  const closeCart = useCallback(() => setCartOpen(false), []);
  const [status, setStatus] = useState("");
  const announce = useCallback((message: string) => {
    // Clear first so repeating the same message is announced again.
    setStatus("");
    window.setTimeout(() => setStatus(message), 30);
  }, []);

  const pageKind: "home" | "about" | "contact" | "extra" | "shop" = shopView
    ? "shop"
    : currentExtraKey
      ? "extra"
      : effectivePage === "about" || effectivePage === "contact"
        ? effectivePage
        : "home";
  const pageLabel = navPages.find((p) => p.key === currentExtraKey)?.label || pageData?.seo?.title || "";
  const shopViewKind = shopView?.kind ?? null;
  const first = pageData?.sections?.[0];
  const overHero = !shopView && first?.type === "hero";
  const heroOwn = first?.type === "hero" ? ownImage(first)?.url : null;
  const shopFirst = shop?.products.find((p) => p.images[0])?.images[0]?.url ?? null;
  const ambient = (shop && shopView ? shopPhoto(shop, shopView) : heroOwn) ?? photos[0]?.url ?? shopFirst;

  const ctx = useMemo(
    () => ({
      design, baseUrl, navPages, photos, hours, profile, pageKind, pageLabel, mode, toggleMode, shop: shop ?? null, siteId, cart, personal,
      cartOpen, openCart, closeCart, announce, searchLabel, query, setQuery, shopViewKind,
    }),
    [
      design, baseUrl, navPages, photos, hours, profile, pageKind, pageLabel, mode, toggleMode, shop, siteId, cart, personal,
      cartOpen, openCart, closeCart, announce, searchLabel, query, shopViewKind,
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
    root.querySelectorAll(".gx-reveal").forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      delete root.dataset.motion;
    };
  }, [motion, pageData, shopView]);

  return (
    <GlassProvider value={ctx}>
      <div ref={rootRef} className={`gx ${design.className}`} data-mode={mode} data-page={pageKind} data-orbs={design.orbs || undefined} style={themeStyle}>
        <TemplateFonts href={design.fonts} />
        <a className="gx-skip" href="#gx-main">
          Skip to content
        </a>
        <Ambient photo={ambient} />
        <Header logoUrl={logoUrl} currentPage={navPage} currentExtraKey={currentExtraKey} />
        <main id="gx-main" tabIndex={-1} data-over={overHero}>
          {shop && shopView ? <ShopViews view={shopView} /> : <Sections pageData={pageData} />}
          {slot ? <div className="gx-container gx-slot"><div className="gx-glass">{slot}</div></div> : null}
        </main>
        <Footer logoUrl={logoUrl} />
        <p className="gx-sr" role="status" aria-live="polite" aria-atomic="true">
          {status}
        </p>
        {shop && !cartOpen ? <StickyCartBar /> : null}
        {shop && cartOpen ? <CartDrawer /> : null}
      </div>
    </GlassProvider>
  );
}

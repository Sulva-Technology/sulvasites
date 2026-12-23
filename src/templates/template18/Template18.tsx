"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";

import { useInlineEditor } from "@/components/inline-editor/InlineEditorContext";
import { getPublicAssetUrl } from "@/lib/assets";
import type { PageData, PageKey } from "@/lib/pageSchema";
import { buildTemplateThemeStyle } from "@/lib/themeVars";
import { siteStartMode } from "@/lib/templateTheme";
import type { TemplateProps } from "@/templates/registry";
import { useColorMode } from "@/templates/shared/colorMode";
import TemplateFonts from "@/templates/shared/fonts";
import { buildEmailLink, buildTelLink, buildWhatsAppLink, navPageHref } from "@/templates/shared/links";
import { sanitizeThemeStyle } from "@/templates/shared/theme";

import T18Section from "./T18Sections";
import "./template18.css";
import { photosOnly } from "@/lib/media";
import { mapSections } from "@/templates/shared/sectionMark";

const FONTS = "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Manrope:wght@400;500;600;700&display=swap";

/** Template 18 — "Haven": hotels, guest houses, lodges and shortlets. */
export default function Template18({
  site,
  profile,
  pages,
  currentPage = "home",
  baseUrl = "",
  pageOverride,
  navPages = [],
  currentExtraKey = null,
  slot,
}: TemplateProps) {
  const editor = useInlineEditor();
  const [menuOpen, setMenuOpen] = useState(false);
  const logoUrl = profile.logo_path ? getPublicAssetUrl(profile.logo_path) : null;
  const effectivePage: PageKey = pageOverride ? "home" : (currentPage ?? "home");
  const navPage: PageKey | null = pageOverride ? null : (currentPage ?? "home");
  const pageData: PageData = pageOverride ?? pages[effectivePage];
  const themeStyle = sanitizeThemeStyle(buildTemplateThemeStyle(site.template_key, profile) as CSSProperties | undefined, "t18");
  const [mode, toggleMode] = useColorMode(siteStartMode(site.template_key, profile.theme_colors));
  const booking = navPages.find((p) => p.key === "booking");
  // "Book" goes to the booking page when the hotel takes online bookings, else to the contact form.
  const bookHref = booking ? navPageHref(baseUrl, booking) : `${baseUrl}/contact`;

  const photos = useMemo(() => {
    const out: Array<{ url: string; alt: string }> = [];
    for (const page of [pageData, pages.home, pages.about, pages.contact]) {
      for (const s of page?.sections ?? []) {
        if (s?.type === "gallery") out.push(...photosOnly(s.images).filter((i) => i.url?.trim()));
      }
    }
    return out;
  }, [pageData, pages]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  const links = [
    { href: baseUrl || "/", label: "Home", on: navPage === "home" },
    { href: `${baseUrl}/about`, label: "About", on: navPage === "about" },
    ...navPages.filter((p) => p.key !== "booking").map((p) => ({ href: navPageHref(baseUrl, p), label: p.label, on: currentExtraKey === p.key })),
    { href: `${baseUrl}/contact`, label: "Contact", on: navPage === "contact" },
  ];
  const sections = (pageData?.sections ?? []).filter((s) => s != null && s.type != null);
  const brand = profile.business_name;

  return (
    <div className="template18" data-mode={mode} style={themeStyle}>
      <TemplateFonts href={FONTS} />
      <header className="t18-header" data-open={menuOpen}>
        <div className="t18-wrap t18-bar">
          <Link className="t18-brand" href={baseUrl || "/"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logoUrl ? <img src={logoUrl} alt="" /> : null}
            <span>{brand}</span>
          </Link>
          <nav id="t18-nav" className="t18-nav" aria-label="Main">
            {links.map((l) => (
              <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined} onClick={() => setMenuOpen(false)}>{l.label}</Link>
            ))}
          </nav>
          <div className="t18-tools">
            <button type="button" className="t18-mode" onClick={toggleMode} aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} mode`}>
              {mode === "dark" ? "☀" : "☾"}
            </button>
            <Link className="t18-btn t18-btn-sm" href={bookHref}>Book</Link>
            <button type="button" className="t18-menu" aria-expanded={menuOpen} aria-controls="t18-nav" onClick={() => setMenuOpen((o) => !o)}>
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
        </div>
      </header>

      <main>
        {mapSections(sections, (section, i) => (
          <T18Section
            key={`${section.type}-${i}`}
            section={section}
            sectionIndex={i}
            hero={{ photo: photos[0], bookHref, compact: effectivePage !== "home" || !!pageOverride, editing: !!editor?.enabled }}
            profile={profile}
          />
        ))}
        {slot}
      </main>

      <footer className="t18-footer">
        <div className="t18-wrap t18-footer-grid">
          <div>
            <p className="t18-footer-brand">{brand}</p>
            {profile.tagline ? <p>{profile.tagline}</p> : null}
          </div>
          <div>
            <h2>Visit</h2>
            {profile.address ? <p>{profile.address}</p> : null}
            {profile.phone ? <p><a href={buildTelLink(profile.phone)}>{profile.phone}</a></p> : null}
            {profile.email ? <p><a href={buildEmailLink(profile.email)}>{profile.email}</a></p> : null}
            {profile.whatsapp ? <p><a href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer">WhatsApp</a></p> : null}
          </div>
          <div>
            <h2>Explore</h2>
            {links.map((l) => <p key={l.href}><Link href={l.href}>{l.label}</Link></p>)}
          </div>
        </div>
      </footer>
    </div>
  );
}

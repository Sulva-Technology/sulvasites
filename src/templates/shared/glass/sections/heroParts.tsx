"use client";

import type { ReactNode } from "react";

import EditableText from "@/components/inline-editor/EditableText";
import type { HeroSection } from "@/lib/pageSchema";
import { useSectionEditor } from "@/templates/shared/edit";
import { heroPhotos } from "@/templates/shared/photos";
import { shopHref, useGlass } from "../ctx";
import { IconArrow } from "../icons";

/** The words, button and photos of a hero, ready for a design to arrange. */
export function useHero(section: HeroSection, sectionIndex?: number, fallbackCta = "Shop now") {
  const { photos: pool, profile, pageKind, baseUrl, shop } = useGlass();
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const photos = heroPhotos(section, pool, pageKind === "home");
  const headline = section.headline || (enabled ? "" : profile.business_name);
  const subtext = section.subtext || (enabled ? "" : profile.tagline || "");
  const href = section.ctaHref || (shop ? shopHref(baseUrl) : "");
  const text = section.ctaText || (enabled ? "" : shop ? fallbackCta : "");

  const title = (as: "h1" | "h2" = "h1", className = "gx-hero-title"): ReactNode => (
    <EditableText as={as} className={className} value={headline} placeholder="Headline" multiline onCommit={(next) => set({ headline: next })} />
  );
  const lead: ReactNode =
    subtext || enabled ? <EditableText as="p" className="gx-lead" value={subtext} placeholder="Hero subtext" multiline onCommit={(next) => set({ subtext: next })} /> : null;
  const cta: ReactNode =
    enabled || (text && href) ? (
      <a className="gx-btn gx-btn-lg gx-hero-cta" href={href || undefined}>
        <EditableText as="span" noSnippet value={text} placeholder={fallbackCta} onCommit={(next) => set({ ctaText: next })} />
        <IconArrow size={18} />
      </a>
    ) : null;
  // A shop that has added products but no photos yet still opens on a picture.
  const photo = photos[0] ?? shop?.products.find((p) => p.images[0])?.images[0] ?? null;
  return { photos, photo, headline, title, lead, cta, enabled };
}

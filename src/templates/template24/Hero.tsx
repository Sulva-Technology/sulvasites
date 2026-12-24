"use client";

import type { HeroProps } from "@/templates/shared/glass/design";
import Img from "@/templates/shared/glass/parts/Img";
import { useHero } from "@/templates/shared/glass/sections/heroParts";

/** The present, already wrapped, and a promise in balloon letters. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { photo, title, lead, cta } = useHero(section, sectionIndex, "Find a gift");
  return (
    <section className="gx-hero r24-hero">
      {photo ? <Img className="gx-hero-img" src={photo.url} alt={photo.alt} eager /> : null}
      <div className="gx-container">
        <div className="gx-panel gx-glass">
          {title()}
          {lead}
          {cta}
        </div>
      </div>
    </section>
  );
}

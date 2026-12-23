"use client";

import type { HeroProps } from "@/templates/shared/glass/design";
import Img from "@/templates/shared/glass/parts/Img";
import { useHero } from "@/templates/shared/glass/sections/heroParts";

/** The piece fills the frame; the words keep to the corner, like a card beside it in the cabinet. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { photo, title, lead, cta } = useHero(section, sectionIndex, "See the cabinet");
  return (
    <section className="gx-hero c23-hero">
      {photo ? <Img className="gx-hero-img" src={photo.url} alt={photo.alt} eager /> : null}
      <div className="gx-container">
        <div className="gx-panel gx-glass gx-deep">
          {title()}
          {lead}
          {cta}
        </div>
      </div>
    </section>
  );
}

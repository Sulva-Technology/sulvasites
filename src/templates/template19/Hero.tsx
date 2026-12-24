"use client";

import type { HeroProps } from "@/templates/shared/glass/design";
import { Melt } from "@/templates/shared/glass/home/home";
import { useHero } from "@/templates/shared/glass/sections/heroParts";

/** The bottle sharp on the right, its colour filling the rest; the last word of the headline leans. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { photo, headline, title, lead, cta, enabled } = useHero(section, sectionIndex, "Find your scent");
  const words = headline.trim().split(/\s+/);
  const last = words.length > 2 ? words.pop() : "";
  return (
    <section className="gx-hero s19-hero">
      <Melt photo={photo} eager />
      <div className="gx-container">
        <div className="gx-panel gx-glass gx-deep">
          {enabled ? (
            title()
          ) : (
            <h1 className="gx-hero-title">
              {words.join(" ")}
              {last ? (
                <>
                  {" "}
                  <em>{last}</em>
                </>
              ) : null}
            </h1>
          )}
          {lead}
          {cta}
        </div>
      </div>
    </section>
  );
}

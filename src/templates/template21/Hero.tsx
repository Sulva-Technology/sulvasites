"use client";

import Link from "next/link";

import type { HeroProps } from "@/templates/shared/glass/design";
import { useHomeShop } from "@/templates/shared/glass/home/home";
import Img from "@/templates/shared/glass/parts/Img";
import { useHero } from "@/templates/shared/glass/sections/heroParts";

/** The stall itself behind one big pane, with the aisles laid out underneath. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { photo, title, lead, cta } = useHero(section, sectionIndex, "Start your basket");
  const { shop, products, baseUrl } = useHomeShop();
  const aisles = (shop?.categories ?? []).filter((c) => products.some((p) => p.categoryId === c.id)).sort((a, b) => a.position - b.position);
  return (
    <section className="gx-hero b21-hero">
      {photo ? <Img className="gx-hero-img" src={photo.url} alt={photo.alt} eager /> : null}
      <div className="gx-container">
        <div className="gx-panel gx-glass">
          {title()}
          {lead}
          {cta}
        </div>
        {aisles.length > 1 ? (
          <nav className="b21-aisles" aria-label="Aisles">
            {aisles.slice(0, 8).map((c) => (
              <Link key={c.id} className="gx-glass gx-deep" href={`${baseUrl}/shop/c/${c.slug}`}>
                {c.name}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
    </section>
  );
}

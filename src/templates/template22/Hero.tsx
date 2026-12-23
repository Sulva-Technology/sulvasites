"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { photoFocus } from "@/lib/photoFocus";
import { formatNaira } from "@/lib/shop/money";
import type { HeroProps } from "@/templates/shared/glass/design";
import { useHomeShop } from "@/templates/shared/glass/home/home";
import { coverPoint, describe, factOf, pinOf, type Point } from "@/templates/shared/glass/lib";
import Img from "@/templates/shared/glass/parts/Img";
import { useHero } from "@/templates/shared/glass/sections/heroParts";
import { priceRange, productHref } from "@/templates/shared/glass/shop/helpers";

/** Matches the hero photo's object-position in template22.css. */
const FOCAL: Point = { x: 50, y: 74 };

/**
 * Prices pinned to the furniture in the photo. A product joins with a "Pin: 53%, 45%" line in its
 * description (how far across the photo, then how far down); the pin follows the photo as it is cropped.
 */
function Pins({ url }: { url: string }) {
  const { products, baseUrl } = useHomeShop();
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ box: { w: number; h: number }; photo: { w: number; h: number } } | null>(null);
  const pinned = useMemo(
    () =>
      products.flatMap((p) => {
        const at = pinOf(factOf(describe(p.description).facts, "Pin"));
        return at ? [{ product: p, at }] : [];
      }).slice(0, 4),
    [products],
  );
  useEffect(() => {
    const el = ref.current;
    const img = el?.parentElement?.querySelector<HTMLImageElement>("img.gx-hero-img");
    if (!el || !img || !pinned.length) return;
    const measure = () => {
      if (img.naturalWidth) setSize({ box: { w: el.clientWidth, h: el.clientHeight }, photo: { w: img.naturalWidth, h: img.naturalHeight } });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    img.addEventListener("load", measure);
    return () => {
      ro.disconnect();
      img.removeEventListener("load", measure);
    };
  }, [pinned.length, url]);
  return (
    <div ref={ref} className="l22-pins">
      {size
        ? pinned.map(({ product, at }) => {
            const p = coverPoint(size.box, size.photo, photoFocus(url) ?? FOCAL, at);
            // Pins that the crop pushes off the photo, or under the bar, stay away.
            if (!p || p.x < 24 || p.x > size.box.w - 150 || p.y < 110 || p.y > size.box.h - 60) return null;
            return (
              <Link key={product.id} className="gx-glass" href={productHref(baseUrl, product)} style={{ left: p.x, top: p.y }}>
                <i aria-hidden="true" />
                <span>
                  <b>{product.name}</b>
                  {formatNaira(priceRange(product).min)}
                </span>
              </Link>
            );
          })
        : null}
    </div>
  );
}

/** A whole room as the front door, priced where things stand. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { photo, title, lead, cta } = useHero(section, sectionIndex, "Shop this room");
  return (
    <section className="gx-hero l22-hero">
      {photo ? <Img className="gx-hero-img" src={photo.url} alt={photo.alt} eager /> : null}
      {photo ? <Pins url={photo.url} /> : null}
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

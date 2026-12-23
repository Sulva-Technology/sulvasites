"use client";

import Link from "next/link";

import { FacetTiles, HomeGrid, Melt, useHomeShop } from "@/templates/shared/glass/home/home";
import { describe, scentNotes } from "@/templates/shared/glass/lib";
import { productHref } from "@/templates/shared/glass/shop/helpers";

/** Scent families: what each word means to a nose, and the colour it is drawn in. */
const MOODS: Array<{ is: RegExp; about: string; tint: string }> = [
  { is: /fresh|citrus|clean|aqua/i, about: "Citrus, mint, sea air", tint: "16, 66, 52" },
  { is: /floral|flower|rose/i, about: "Rose, jasmine, peony", tint: "138, 24, 66" },
  { is: /wood|earth/i, about: "Cedar, vetiver, amber", tint: "92, 48, 18" },
  { is: /oud|smok|leather|dark/i, about: "Smoke, leather, resin", tint: "24, 8, 12" },
  { is: /sweet|gourmand|vanilla/i, about: "Vanilla, honey, tonka", tint: "138, 66, 4" },
];
const TINTS = ["92, 48, 18", "138, 24, 66", "16, 66, 52", "60, 26, 82", "24, 8, 12", "138, 66, 4"];
const moodOf = (value: string) => MOODS.find((m) => m.is.test(value));

export default function Blocks() {
  const { products, baseUrl } = useHomeShop();
  const worn = products.map((p) => ({ p, notes: scentNotes(describe(p.description).facts) })).find((x) => x.notes.length);
  const photo = worn ? (worn.p.images[1] ?? worn.p.images[0] ?? null) : null;
  return (
    <>
      <div className="gx-container">
        <FacetTiles title="Shop by mood" about={(v) => moodOf(v)?.about ?? null} tone={(v, i) => moodOf(v)?.tint ?? TINTS[i % TINTS.length]!} tileClass="gx-deep s19-mood" />
        <HomeGrid />
      </div>
      {worn ? (
        <section className="s19-wears">
          <Melt photo={photo} side="left" />
          <div className="gx-container">
            <div className="gx-panel gx-glass gx-reveal">
              <h2 className="gx-h2">How {worn.p.name} wears through the day</h2>
              <dl className="gx-notes">
                {worn.notes.map((n) => (
                  <div key={n.label}>
                    <dt>{n.label}</dt>
                    <dd>{n.value}</dd>
                  </div>
                ))}
              </dl>
              <Link className="gx-btn gx-btn-lg" href={productHref(baseUrl, worn.p)}>
                Shop {worn.p.name}
              </Link>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

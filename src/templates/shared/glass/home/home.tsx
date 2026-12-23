"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";

import type { ShopProduct } from "@/lib/shop/types";
import { shopHref, useGlass } from "../ctx";
import { IconArrow } from "../icons";
import { groupValues, hasValue, smallPhoto } from "../lib";
import Img from "../parts/Img";
import { ProductGrid } from "../shop/ProductCard";

const NONE: ShopProduct[] = [];

/** The catalogue for the home page: featured products first, in the owner's order. */
export function useHomeShop() {
  const { shop, baseUrl, design } = useGlass();
  const products = shop?.products ?? NONE;
  const ordered = useMemo(() => [...products].sort((a, b) => Number(b.featured) - Number(a.featured) || a.position - b.position), [products]);
  const facetHref = (value: string) => `${shopHref(baseUrl)}?is=${encodeURIComponent(value)}`;
  const facets = useMemo(() => (design.facet ? groupValues(ordered, design.facet.labels) : []), [design.facet, ordered]);
  return { shop, baseUrl, products: ordered, facets, facetHref };
}

export const countOf = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** Products under a heading, with the design's own way of narrowing them down beside it when asked for. */
export function HomeGrid({ max = 8, filter = false, wideFirst = false, headClass = "" }: { max?: number; filter?: boolean; wideFirst?: boolean; headClass?: string }) {
  const { design, baseUrl } = useGlass();
  const { products, facets } = useHomeShop();
  const [only, setOnly] = useState<string | null>(null);
  const labels = design.facet?.labels ?? [];
  const list = only ? products.filter((p) => hasValue(p, labels, only)) : products;
  return (
    <div className="gx-block">
      <div className="gx-block-head gx-reveal">
        <h2 className={`gx-h2 ${headClass}`}>{design.words.grid}</h2>
        {filter && facets.length > 1 ? (
          <div className="gx-seg gx-glass" role="group" aria-label={design.facet?.title}>
            <button type="button" aria-pressed={!only} onClick={() => setOnly(null)}>
              All
            </button>
            {facets.slice(0, 4).map((f) => (
              <button key={f.value} type="button" aria-pressed={only === f.value} onClick={() => setOnly(f.value)}>
                {f.value}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <ProductGrid products={list.slice(0, max)} wideFirst={wideFirst && !only} />
      {products.length > max ? (
        <Link className="gx-btn gx-btn-lg gx-seeall" href={shopHref(baseUrl)}>
          See all {products.length} <IconArrow size={18} />
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Tiles for the ways into a shop (moods, ages, occasions). Without at least two values in the products'
 * details it falls back to the shop's categories, so the block is never empty or made up.
 */
export function FacetTiles({ title, about, tone, tileClass = "", headClass = "" }: {
  title: string;
  /** A line that explains a value, when the design knows one. */
  about?: (value: string) => string | null;
  /** "r, g, b" tint for the tile, when the design colours them. */
  tone?: (value: string, index: number) => string | null;
  tileClass?: string;
  headClass?: string;
}) {
  const { shop, baseUrl, products, facets, facetHref } = useHomeShop();
  if (!shop) return null;
  const byFacet = facets.length > 1;
  const items = byFacet
    ? facets.map((f) => ({ label: f.value, href: facetHref(f.value), text: about?.(f.value) ?? countOf(f.count) }))
    : [...shop.categories]
        .sort((a, b) => a.position - b.position)
        .map((c) => ({ label: c.name, href: `${baseUrl}/shop/c/${c.slug}`, count: products.filter((p) => p.categoryId === c.id).length }))
        .filter((c) => c.count > 0)
        .map((c) => ({ label: c.label, href: c.href, text: countOf(c.count) }));
  if (items.length < 2) return null;
  return (
    <div className="gx-block">
      <h2 className={`gx-h2 gx-reveal ${headClass}`}>{byFacet ? title : "Where to start"}</h2>
      <div className="gx-facets">
        {items.slice(0, 6).map((it, i) => {
          const tint = tone?.(it.label, i);
          return (
            <Link key={it.label} href={it.href} className={`gx-facet gx-glass gx-reveal ${tileClass}`} style={{ "--d": i, ...(tint ? { "--tint": tint } : {}) } as CSSProperties}>
              <b>{it.label}</b>
              <span>{it.text}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** A photo that is sharp on one side and melts into its own blur on the other. */
export function Melt({ photo, side = "right", eager = false }: { photo: { url: string; alt: string } | null; side?: "left" | "right"; eager?: boolean }) {
  if (!photo) return null;
  return (
    <div className="gx-melt" data-side={side}>
      <Img src={smallPhoto(photo.url)} eager={eager} />
      <Img src={photo.url} alt={photo.alt} eager={eager} />
    </div>
  );
}

/** A full-width photo with one pane of glass on it. */
export function Band({ photo, className = "", children }: { photo: { url: string; alt: string } | null | undefined; className?: string; children: ReactNode }) {
  return (
    <section className={`gx-photoband ${className}`} data-photo={!!photo}>
      {photo ? <Img className="gx-band-img" src={photo.url} /> : null}
      <div className="gx-container">{children}</div>
    </section>
  );
}

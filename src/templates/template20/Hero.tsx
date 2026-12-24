"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";

import { formatNaira } from "@/lib/shop/money";
import { shopHref, useGlass } from "@/templates/shared/glass/ctx";
import type { HeroProps } from "@/templates/shared/glass/design";
import { useHomeShop } from "@/templates/shared/glass/home/home";
import { IconSearch } from "@/templates/shared/glass/icons";
import { describe } from "@/templates/shared/glass/lib";
import Img from "@/templates/shared/glass/parts/Img";
import { useHero } from "@/templates/shared/glass/sections/heroParts";
import { priceRange, productHref } from "@/templates/shared/glass/shop/helpers";
import { useQuickAdd } from "@/templates/shared/glass/shop/ProductCard";
import type { ShopProduct } from "@/lib/shop/types";

function Featured({ product }: { product: ShopProduct }) {
  const { baseUrl, openCart } = useGlass();
  const { target, atMax, add } = useQuickAdd(product);
  const { min, max } = priceRange(product);
  return (
    <aside className="v20-pick gx-glass" aria-label="Featured">
      <div>
        <h2>
          <Link href={productHref(baseUrl, product)}>{product.name}</Link>
        </h2>
        <p>{describe(product.description).lead}</p>
        <p className="v20-price">
          {min !== max ? "From " : null}
          {formatNaira(min)}
        </p>
      </div>
      {typeof target === "object" ? (
        <button
          type="button"
          className="gx-btn gx-btn-lg"
          aria-disabled={atMax}
          onClick={() => {
            add();
            openCart();
          }}
        >
          Add to cart
        </button>
      ) : (
        <Link className="gx-btn gx-btn-lg" href={productHref(baseUrl, product)}>
          See it
        </Link>
      )}
    </aside>
  );
}

/** One gadget on a loud wall, a headline as wide as the photo, and the shop's search under it. */
export default function Hero({ section, sectionIndex }: HeroProps) {
  const { baseUrl, design, query, setQuery } = useGlass();
  const { photo, title, lead, cta } = useHero(section, sectionIndex, "Shop everything");
  const { products, shop } = useHomeShop();
  const router = useRouter();
  const first = products[0];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    router.push(`${shopHref(baseUrl)}${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
  };
  return (
    <section className="gx-hero v20-hero">
      {photo ? <Img className="gx-hero-img" src={photo.url} alt={photo.alt} eager /> : null}
      <span className="v20-wash" aria-hidden="true" />
      <div className="gx-container">
        <div className="v20-say">
          {title()}
          {lead}
        </div>
        <div className="v20-foot">
          <div className="v20-find">
            {cta}
            {shop && products.length ? (
              <form className="gx-search gx-glass" role="search" onSubmit={submit}>
                <label className="gx-sr" htmlFor="v20-q">
                  {design.words.search}
                </label>
                <IconSearch size={20} />
                <input id="v20-q" type="search" placeholder={design.words.search} value={query} onChange={(e) => setQuery(e.target.value)} />
                <button type="submit" className="gx-btn">
                  Search
                </button>
              </form>
            ) : null}
          </div>
          {first ? <Featured product={first} /> : null}
        </div>
      </div>
    </section>
  );
}

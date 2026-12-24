"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct } from "@/lib/shop/types";
import { useGlass } from "@/templates/shared/glass/ctx";
import { Band, HomeGrid, useHomeShop } from "@/templates/shared/glass/home/home";
import { describe, factOf } from "@/templates/shared/glass/lib";
import { priceRange, productHref } from "@/templates/shared/glass/shop/helpers";
import { useQuickAdd } from "@/templates/shared/glass/shop/ProductCard";

/** A ready-measured set of ingredients: any product whose description has a "Contains:" line. */
function Bundle({ product }: { product: ShopProduct }) {
  const { baseUrl, openCart, design } = useGlass();
  const { target, atMax, add } = useQuickAdd(product);
  const { lead, facts } = describe(product.description);
  return (
    <Band photo={product.images[0]} className="b21-bundle">
      <div className="gx-panel gx-glass gx-reveal">
        <h2 className="gx-h2">{product.name}</h2>
        {lead ? <p className="gx-lead">{lead}</p> : null}
        <p className="b21-inside">
          <b>Inside:</b> {factOf(facts, "Contains")}
        </p>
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
            Add to {design.words.cart}, {formatNaira(priceRange(product).min)}
          </button>
        ) : (
          <Link className="gx-btn gx-btn-lg" href={productHref(baseUrl, product)}>
            See what is inside
          </Link>
        )}
      </div>
    </Band>
  );
}

export default function Blocks() {
  const { products } = useHomeShop();
  const bundle = products.find((p) => factOf(describe(p.description).facts, "Contains"));
  return (
    <>
      <div className="gx-container">
        <HomeGrid max={12} headClass="b21-sign gx-glass gx-deep" />
      </div>
      {bundle ? <Bundle product={bundle} /> : null}
    </>
  );
}

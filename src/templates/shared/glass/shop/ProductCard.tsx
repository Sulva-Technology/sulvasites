"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct } from "@/lib/shop/types";
import { useGlass } from "../ctx";
import { pane } from "../design";
import { IconPlus } from "../icons";
import { valuesOf } from "../lib";
import Img from "../parts/Img";
import { isOnSale, priceRange, productHref, productSoldOut, quickAddTarget } from "./helpers";
import Stepper from "./Stepper";

export function PriceText({ product }: { product: ShopProduct }) {
  const { min, max } = priceRange(product);
  return (
    <span className="gx-price">
      {min !== max ? "From " : null}
      {formatNaira(min)}
      {isOnSale(product) && min === max && min === product.priceKobo ? (
        <s>
          <span className="gx-sr">Was </span>
          {formatNaira(product.compareAtKobo ?? 0)}
        </s>
      ) : null}
    </span>
  );
}

/** One-tap adding for a product that needs no choices made, with how many are already in the cart. */
export function useQuickAdd(product: ShopProduct) {
  const { cart, announce, design, personal } = useGlass();
  const target = quickAddTarget(product);
  const line = typeof target === "object" ? { productId: product.id, variantId: target.variantId } : null;
  const qty = line && cart.ready ? cart.lines.filter((l) => l.productId === line.productId && l.variantId === line.variantId).reduce((n, l) => n + l.quantity, 0) : 0;
  const stock = line?.variantId ? (product.variants.find((v) => v.id === line.variantId)?.stock ?? null) : null;
  const atMax = stock !== null && qty >= stock;
  const add = () => {
    if (!line || atMax) return;
    // A fresh one carries no engraving or card left over from an earlier one.
    if (qty === 0) personal.list.filter((n) => n.productId === line.productId && n.variantId === line.variantId).forEach((n) => personal.set({ ...n, text: "" }));
    cart.add({ ...line, quantity: 1 });
    announce(`${product.name} added to your ${design.words.cart}`);
  };
  const less = () => {
    if (!line) return;
    cart.adjustQuantity(line, -1);
    announce(qty <= 1 ? `${product.name} removed from your ${design.words.cart}` : `${product.name}: ${qty - 1}`);
  };
  return { target, qty, atMax, add, less };
}

/** Glass product card: photo, name, the design's own line, price, and a way to add it. */
export default function ProductCard({ product, eager = false, wide = false }: { product: ShopProduct; eager?: boolean; wide?: boolean }) {
  const { baseUrl, design } = useGlass();
  const { target, qty, atMax, add, less } = useQuickAdd(product);
  const [first, second] = product.images;
  const { min, max } = priceRange(product);
  const sold = productSoldOut(product) || target === "out";
  const href = productHref(baseUrl, product);
  const line = design.line(product);
  const chips = design.cardChip ? valuesOf(product, design.cardChip) : [];
  const chip = chips.length === 1 ? chips[0] : null;

  return (
    <article className={`gx-card ${pane(design, "card")}`} data-sold={sold} data-wide={wide}>
      <Link href={href} className="gx-card-photo" tabIndex={-1} aria-hidden="true">
        {first ? <Img src={first.url} eager={eager} /> : <span>{product.name.slice(0, 1)}</span>}
        {second ? <Img className="gx-card-second" src={second.url} /> : null}
        {sold ? <span className="gx-flag">Sold out</span> : isOnSale(product) && min === max && min === product.priceKobo ? <span className="gx-flag">Save {formatNaira((product.compareAtKobo ?? 0) - product.priceKobo)}</span> : null}
      </Link>
      <div className="gx-card-text">
        <h3>
          <Link href={href}>{product.name}</Link>
        </h3>
        {line ? <p className="gx-card-line">{line}</p> : null}
        <PriceText product={product} />
        {chip ? (
          <span className="gx-chip" data-first={/new/i.test(chip)}>
            {chip}
          </span>
        ) : null}
      </div>
      {sold ? null : design.cardStepper ? (
        qty > 0 && target !== "choose" ? (
          <Stepper label={`${product.name} in your ${design.words.cart}`} value={qty} onLess={less} onMore={add} moreDisabled={atMax} />
        ) : target === "choose" ? (
          <Link className="gx-addbar" href={href} aria-label={`Choose options for ${product.name}`}>
            Choose
          </Link>
        ) : (
          <button type="button" className="gx-addbar" onClick={add} aria-label={`Add ${product.name}`}>
            Add
          </button>
        )
      ) : target === "choose" ? null : (
        <button type="button" className="gx-add" onClick={add} aria-disabled={atMax} aria-label={atMax ? `All available stock of ${product.name} is in your ${design.words.cart}` : `Add ${product.name}`}>
          {qty > 0 ? <b aria-hidden="true">{qty}</b> : <IconPlus size={20} />}
        </button>
      )}
    </article>
  );
}

export function ProductGrid({ products, eager = 0, wideFirst = false }: { products: ShopProduct[]; eager?: number; wideFirst?: boolean }) {
  // A wide first card needs others beside it. With one or two products it would stretch across the row and crop its photo to a strip.
  const lead = wideFirst && products.length > 2;
  return (
    <ul className="gx-grid" data-count={Math.min(products.length, 4)}>
      {products.map((p, i) => (
        <li key={p.id} data-wide={lead && i === 0 ? true : undefined}>
          <ProductCard product={p} eager={i < eager} wide={lead && i === 0} />
        </li>
      ))}
    </ul>
  );
}

"use client";

import { formatNaira } from "@/lib/shop/money";
import { useGlass } from "../ctx";
import { IconBag } from "../icons";
import { useBag } from "./useBag";

/** On phones, the way back to the cart from anywhere in the shop. Hidden where the page already carries it. */
export default function StickyCartBar() {
  const { openCart, shopViewKind, design } = useGlass();
  const { subtotal, count, ready } = useBag();
  if (!ready || count === 0) return null;
  if (shopViewKind === "cart" || shopViewKind === "checkout" || shopViewKind === "order" || shopViewKind === "product") return null;
  return (
    <button type="button" className="gx-btn gx-cbar" onClick={openCart} aria-haspopup="dialog">
      <IconBag size={20} /> See your {design.words.cart}, {count} {count === 1 ? "item" : "items"}
      <b>{formatNaira(subtotal)}</b>
    </button>
  );
}

"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { shopHref, useGlass } from "../ctx";
import { IconArrow, IconBag, IconClose } from "../icons";
import CartLines from "./CartLines";
import { useBag } from "./useBag";
import { useFocusTrap } from "./useFocusTrap";
import WhatsAppOrderButton from "./WhatsAppOrderButton";

/** The cart as a glass sheet. Mounted only while open: focus moves in and stays, Escape and the scrim close it. */
export default function CartDrawer() {
  const { baseUrl, closeCart, design } = useGlass();
  const { rows, subtotal, count, ready } = useBag();
  const ref = useFocusTrap<HTMLElement>(closeCart, "[data-autofocus]");
  const word = design.words.cart;
  return (
    <div className="gx-drawer">
      <div className="gx-scrim" onClick={closeCart} aria-hidden="true" />
      <aside ref={ref} className="gx-sheet gx-glass" role="dialog" aria-modal="true" aria-labelledby="gx-drawer-h" tabIndex={-1}>
        <header>
          <h2 id="gx-drawer-h" className="gx-h3">
            Your {word}
            {ready && count > 0 ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}
          </h2>
          <button type="button" className="gx-icon" aria-label={`Close ${word}`} onClick={closeCart} data-autofocus>
            <IconClose size={18} />
          </button>
        </header>
        {ready && rows.length > 0 ? (
          <>
            <div className="gx-sheet-body">
              <CartLines rows={rows} onNavigate={closeCart} />
            </div>
            <footer>
              <p className="gx-sum">
                <span>Before delivery</span>
                <b>{formatNaira(subtotal)}</b>
              </p>
              <Link className="gx-btn gx-btn-lg gx-btn-block" href={`${shopHref(baseUrl)}/checkout`} onClick={closeCart}>
                Checkout <IconArrow size={18} />
              </Link>
              <WhatsAppOrderButton rows={rows} onNavigate={closeCart} />
              <Link className="gx-textbtn" href={`${shopHref(baseUrl)}/cart`} onClick={closeCart}>
                Open the full {word}
              </Link>
            </footer>
          </>
        ) : (
          <div className="gx-empty">
            <span className="gx-empty-ico" aria-hidden="true">
              <IconBag size={30} />
            </span>
            <p className="gx-h3">{ready ? `Your ${word} is empty` : `Loading your ${word}`}</p>
            {ready ? (
              <Link className="gx-btn" href={shopHref(baseUrl)} onClick={closeCart}>
                Keep shopping
              </Link>
            ) : null}
          </div>
        )}
      </aside>
    </div>
  );
}

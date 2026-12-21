"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { ticketsHref, useT11 } from "../ctx";
import { IconTicket } from "../icons";
import { useBag } from "./useBag";

/** Phone-only bar while the bag has tickets: count, total and a checkout shortcut (hidden on bag/checkout/order). */
export default function StickyBagBar() {
  const { baseUrl, openCart, shopViewKind } = useT11();
  const { subtotal, count, ready } = useBag();
  if (!ready || count === 0) return null;
  if (shopViewKind === "cart" || shopViewKind === "checkout" || shopViewKind === "order") return null;

  return (
    <div className="t11-tk-bar" role="region" aria-label="Your tickets">
      <button type="button" className="t11-tk-bar-open" onClick={openCart} aria-haspopup="dialog">
        <span className="t11-tk-bar-ico">
          <IconTicket size={22} />
          <span className="t11-tk-badge" aria-hidden="true">
            {count > 99 ? "99+" : count}
          </span>
        </span>
        <span className="t11-tk-bar-text">
          <b>{formatNaira(subtotal)}</b>
          <small>
            {count} {count === 1 ? "ticket" : "tickets"}
          </small>
        </span>
      </button>
      <Link className="t11-btn t11-btn-peach" href={`${ticketsHref(baseUrl)}/checkout`}>
        Checkout
      </Link>
    </div>
  );
}

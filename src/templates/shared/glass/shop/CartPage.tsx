"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { shopHref, useGlass } from "../ctx";
import { IconArrow, IconBag } from "../icons";
import CartLines from "./CartLines";
import { useBag } from "./useBag";
import WhatsAppOrderButton from "./WhatsAppOrderButton";

/** The cart as a page: the items on one sheet of glass, the total and ways to pay on another. */
export default function CartPage() {
  const { baseUrl, design } = useGlass();
  const { rows, subtotal, blocked, ready, count } = useBag();
  const word = design.words.cart;
  return (
    <section className="gx-shop">
      <div className="gx-container">
        <header className="gx-shophead gx-glass">
          <div className="gx-shophead-row">
            <Link className="gx-textbtn" href={shopHref(baseUrl)}>
              Keep shopping
            </Link>
            {ready && count ? <span>{count} {count === 1 ? "item" : "items"}</span> : null}
          </div>
          <h1 className="gx-h1">Your {word}</h1>
          {!ready ? <p role="status">Loading your {word}</p> : null}
        </header>
        {ready && rows.length === 0 ? (
          <div className="gx-empty gx-glass">
            <span className="gx-empty-ico" aria-hidden="true">
              <IconBag size={30} />
            </span>
            <p className="gx-h3">Nothing in here yet</p>
            <p>Add something and it will wait for you here.</p>
            <Link className="gx-btn gx-btn-lg" href={shopHref(baseUrl)}>
              See the shop
            </Link>
          </div>
        ) : ready ? (
          <div className="gx-two">
            <div className="gx-pad gx-glass">
              <CartLines rows={rows} />
            </div>
            <aside className="gx-pad gx-glass gx-stick" aria-label="Order summary">
              <p className="gx-sum gx-sum-lg">
                <span>Total before delivery</span>
                <b>{formatNaira(subtotal)}</b>
              </p>
              <p>Delivery is worked out at checkout.</p>
              {blocked ? (
                <p className="gx-err" role="alert">
                  Remove the unavailable items to continue.
                </p>
              ) : null}
              <Link className="gx-btn gx-btn-lg gx-btn-block" href={`${shopHref(baseUrl)}/checkout`}>
                Checkout <IconArrow size={18} />
              </Link>
              <WhatsAppOrderButton rows={rows} />
            </aside>
          </div>
        ) : null}
      </div>
    </section>
  );
}

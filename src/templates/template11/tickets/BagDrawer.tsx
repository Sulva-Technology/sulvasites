"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { useFocusTrap } from "@/templates/template7/shop/useFocusTrap";
import { ticketsHref, useT11 } from "../ctx";
import { IconArrow, IconClose, IconTicket } from "../icons";
import BagLines from "./BagLines";
import { useBag } from "./useBag";

/** Slide-out ticket bag. Mounted only while open: focus is trapped, Escape and the scrim close it. */
export default function BagDrawer() {
  const { baseUrl, closeCart } = useT11();
  const { rows, subtotal, count, ready } = useBag();
  const ref = useFocusTrap<HTMLElement>(closeCart, "[data-autofocus]");

  return (
    <div className="t11-tk-drawer-root">
      <div className="t11-tk-scrim" onClick={closeCart} aria-hidden="true" />
      <aside ref={ref} className="t11-tk-drawer" role="dialog" aria-modal="true" aria-labelledby="t11-bag-title" tabIndex={-1}>
        <header className="t11-tk-drawer-head">
          <h2 id="t11-bag-title" className="t11-tk-summary-title">
            Your tickets{ready && count > 0 ? <span className="t11-muted"> ({count})</span> : null}
          </h2>
          <button type="button" className="t11-icon-btn" aria-label="Close your tickets" onClick={closeCart} data-autofocus>
            <IconClose />
          </button>
        </header>

        {ready && rows.length > 0 ? (
          <>
            <div className="t11-tk-drawer-body">
              <BagLines rows={rows} onNavigate={closeCart} />
            </div>
            <footer className="t11-tk-drawer-foot">
              <p className="t11-tk-sum">
                <span>Total</span>
                <b>{formatNaira(subtotal)}</b>
              </p>
              <Link className="t11-btn t11-btn-lg t11-btn-block" href={`${ticketsHref(baseUrl)}/checkout`} onClick={closeCart}>
                Checkout <IconArrow size={18} />
              </Link>
              <Link className="t11-btn t11-btn-ghost t11-btn-block" href={`${ticketsHref(baseUrl)}/cart`} onClick={closeCart}>
                View tickets
              </Link>
            </footer>
          </>
        ) : (
          <div className="t11-tk-empty">
            <span className="t11-tk-empty-ico" aria-hidden="true">
              <IconTicket size={34} />
            </span>
            <p className="t11-tk-empty-title">{ready ? "No tickets yet" : "Loading your tickets"}</p>
            {ready ? (
              <Link className="t11-btn" href={ticketsHref(baseUrl)} onClick={closeCart}>
                See events
              </Link>
            ) : null}
          </div>
        )}
      </aside>
    </div>
  );
}

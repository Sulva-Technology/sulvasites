"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import { ticketsHref, useT11 } from "../ctx";
import { IconArrow, IconTicket } from "../icons";
import BagLines from "./BagLines";
import { useBag } from "./useBag";

/** Full-page ticket bag. */
export default function BagPage() {
  const { baseUrl } = useT11();
  const { rows, subtotal, blocked, ready } = useBag();

  return (
    <section className="t11-section t11-tk-page">
      <div className="t11-container">
        <header className="t11-tk-page-head">
          <nav className="t11-crumbs" aria-label="Breadcrumb">
            <Link href={ticketsHref(baseUrl)}>Tickets</Link>
            <span aria-hidden="true">✦</span>
            <span aria-current="page">Your tickets</span>
          </nav>
          <h1 className="t11-h1">Your tickets</h1>
        </header>

        {!ready ? (
          <p className="t11-muted" role="status">
            Loading your tickets
          </p>
        ) : rows.length === 0 ? (
          <div className="t11-tk-empty">
            <span className="t11-tk-empty-ico" aria-hidden="true">
              <IconTicket size={34} />
            </span>
            <p className="t11-tk-empty-title">No tickets yet</p>
            <p className="t11-muted">Pick an event and your tickets will wait for you here.</p>
            <Link className="t11-btn t11-btn-lg" href={ticketsHref(baseUrl)}>
              See events
            </Link>
          </div>
        ) : (
          <div className="t11-tk-layout">
            <div className="t11-tk-panel">
              <BagLines rows={rows} />
            </div>
            <aside className="t11-tk-summary" aria-label="Ticket summary">
              <h2 className="t11-tk-summary-title">Summary</h2>
              <p className="t11-tk-sum">
                <span>Total</span>
                <b>{formatNaira(subtotal)}</b>
              </p>
              <p className="t11-tk-fine">No booking or delivery fees. You show your reference at the door.</p>
              {blocked ? (
                <p className="t11-tk-error" role="alert">
                  Remove the tickets marked above to continue.
                </p>
              ) : null}
              <Link className="t11-btn t11-btn-lg t11-btn-block" href={`${ticketsHref(baseUrl)}/checkout`}>
                Checkout <IconArrow size={18} />
              </Link>
              <Link className="t11-textlink t11-tk-center" href={ticketsHref(baseUrl)}>
                Keep browsing
              </Link>
            </aside>
          </div>
        )}
      </div>
    </section>
  );
}

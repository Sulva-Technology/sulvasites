"use client";

import Link from "next/link";

import { productSoldOut } from "@/templates/template7/shop/helpers";
import { hasTickets, ticketsHref, useT11 } from "../ctx";
import { IconArrow } from "../icons";
import { eventInfo, eventPassed } from "./eventInfo";
import TicketCard from "./TicketCard";

/** Home page band: up to three upcoming events on sale, with a link to all tickets. */
export default function OnSale() {
  const ctx = useT11();
  if (!ctx.shop || !hasTickets(ctx)) return null;
  const now = new Date();
  const upcoming = ctx.shop.products
    .map((p) => ({ p, info: eventInfo(p.description) }))
    .filter(({ p, info }) => !eventPassed(info, now) && !productSoldOut(p))
    .sort((a, b) => (a.info.date?.getTime() ?? Infinity) - (b.info.date?.getTime() ?? Infinity) || a.p.position - b.p.position)
    .slice(0, 3)
    .map((x) => x.p);
  if (!upcoming.length) return null;

  return (
    <section id="tickets" className="t11-section t11-tint t11-tk-onsale" aria-labelledby="t11-onsale-h">
      <div className="t11-container">
        <header className="t11-head t11-head-split t11-reveal">
          <div>
            <span className="t11-kicker">Tickets</span>
            <h2 id="t11-onsale-h" className="t11-h2">
              On sale <span className="t11-hl">now</span>
            </h2>
          </div>
          <Link className="t11-textlink" href={ticketsHref(ctx.baseUrl)}>
            All events <IconArrow size={18} />
          </Link>
        </header>
        <div className="t11-packages t11-tk-grid" data-count={upcoming.length}>
          {upcoming.map((p, i) => (
            <TicketCard key={p.id} product={p} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}

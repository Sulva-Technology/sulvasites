"use client";

import Link from "next/link";

import { productSoldOut } from "@/templates/template7/shop/helpers";
import { ticketsHref, useT11 } from "../ctx";
import { Confetti, IconTicket, Mesh } from "../icons";
import { eventInfo, eventPassed } from "./eventInfo";
import TicketCard from "./TicketCard";

/**
 * Every event on sale, soonest first (dated events before undated ones; ended or sold-out events last).
 * A category route (/shop/c/<slug>) shows one series or season.
 */
export default function TicketList({ categorySlug }: { categorySlug?: string }) {
  const { shop, baseUrl, profile } = useT11();
  if (!shop) return null;

  const cats = [...shop.categories].sort((a, b) => a.position - b.position);
  const active = categorySlug ? cats.find((c) => c.slug === categorySlug) ?? null : null;
  const now = new Date();
  const events = shop.products
    .filter((p) => !active || p.categoryId === active.id)
    .map((p) => {
      const info = eventInfo(p.description);
      return { p, off: eventPassed(info, now) || productSoldOut(p), at: info.date?.getTime() ?? Infinity };
    })
    .sort((a, b) => Number(a.off) - Number(b.off) || a.at - b.at || a.p.position - b.p.position)
    .map((x) => x.p);

  return (
    <>
      <section className="t11-hero t11-hero-page t11-tk-hero" data-photo="false">
        <Mesh />
        <Confetti set="band" />
        <div className="t11-container t11-page-grid">
          <div className="t11-page-text">
            <nav className="t11-crumbs" aria-label="Breadcrumb">
              <Link href={`${baseUrl}/`}>Home</Link>
              <span aria-hidden="true">✦</span>
              {active ? (
                <>
                  <Link href={ticketsHref(baseUrl)}>Tickets</Link>
                  <span aria-hidden="true">✦</span>
                </>
              ) : null}
              <span aria-current="page">{active ? active.name : "Tickets"}</span>
            </nav>
            <h1 className="t11-h1">
              {active ? (
                active.name
              ) : (
                <>
                  Get your <span className="t11-hl">tickets</span>
                </>
              )}
            </h1>
            <p className="t11-lead">
              Pick your event and ticket, pay securely online, then show your order reference at the door. Your name goes on{" "}
              {profile.business_name}&apos;s guest list.
            </p>
          </div>
        </div>
      </section>

      <section className="t11-section t11-tk-section">
        <div className="t11-container">
          {cats.length > 1 ? (
            <nav className="t11-tk-tabs" aria-label="Event series">
              <Link href={ticketsHref(baseUrl)} data-active={!active} aria-current={!active ? "page" : undefined}>
                All events
              </Link>
              {cats.map((c) => (
                <Link
                  key={c.id}
                  href={`${ticketsHref(baseUrl)}/c/${c.slug}`}
                  data-active={active?.id === c.id}
                  aria-current={active?.id === c.id ? "page" : undefined}
                >
                  {c.name}
                </Link>
              ))}
            </nav>
          ) : null}

          {events.length === 0 ? (
            <div className="t11-tk-empty">
              <span className="t11-tk-empty-ico" aria-hidden="true">
                <IconTicket size={34} />
              </span>
              <p className="t11-tk-empty-title">No tickets on sale right now</p>
              <p className="t11-muted">New events are announced here first. Check back soon.</p>
            </div>
          ) : (
            <div className="t11-packages t11-tk-grid" data-count={Math.min(events.length, 3)}>
              {events.map((p, i) => (
                <TicketCard key={p.id} product={p} index={i} />
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

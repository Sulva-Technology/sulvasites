import Link from "next/link";

import { eventBadge, formatEventWhen, placeOf, priceRange, soldOut, type SiteEvent } from "@/lib/events/core";
import "./events.css";

/** Event cards: date, name, when, where, price. `past` ones are kept as a record and sell nothing. */
export default function EventList({ events, baseUrl, past }: { events: SiteEvent[]; baseUrl: string; past?: boolean }) {
  return (
    <ul className="sb-ev-list" data-past={past || undefined}>
      {events.map((e) => {
        const badge = eventBadge(e.starts_at);
        const place = placeOf(e);
        const gone = soldOut(e.tickets);
        return (
          <li key={e.id}>
            <Link className="sb-ev-card" href={`${baseUrl}/events/${e.slug}`}>
              <span className="sb-ev-pic" data-empty={!e.photo || undefined}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.photo ? <img src={e.photo} alt="" loading="lazy" /> : null}
                <span className="sb-ev-date" aria-hidden="true"><b>{badge.day}</b>{badge.month}</span>
              </span>
              <span className="sb-ev-body">
                <span className="sb-ev-name">{e.name}</span>
                <span className="sb-ev-when">{formatEventWhen(e.starts_at, e.ends_at)}</span>
                {place ? <span className="sb-ev-when">{place}</span> : null}
                {past ? null : (
                  <span className="sb-ev-foot">
                    <b>{gone ? "Sold out" : priceRange(e.tickets)}</b>
                    <span>{e.tickets.length && !gone ? "Get tickets" : "See details"}</span>
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

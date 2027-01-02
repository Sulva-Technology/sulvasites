import Link from "next/link";

import { eventOver, formatEventWhen, mapLink, placeOf, splitEvents, type EventPay, type SiteEvent } from "@/lib/events/core";
import EventList from "./EventList";
import TicketForm from "./TicketForm";
import "./events.css";

const PAST_SHOWN = 6;

/** /events: what is coming up, then what has been. */
export function EventsIndex({ events, baseUrl, now }: { events: SiteEvent[]; baseUrl: string; now: number }) {
  const { upcoming, past } = splitEvents(events, now);
  return (
    <section className="sb-ev">
      <div className="sb-ev-in">
        {upcoming.length ? <EventList events={upcoming} baseUrl={baseUrl} /> : <p className="sb-ev-note">Nothing is planned right now. Check back soon.</p>}
        {past.length ? (
          <div className="sb-ev-past">
            <h2>Past events</h2>
            <EventList events={past.slice(0, PAST_SHOWN)} baseUrl={baseUrl} past />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** /events/<name>: the event, with its tickets beside it. `siteId` is absent in previews. */
export function EventDetail({ event, baseUrl, siteId, pay, now }: { event: SiteEvent; baseUrl: string; siteId?: string; pay: EventPay; now: number }) {
  const over = eventOver(event, now);
  const place = placeOf(event);
  const map = mapLink(event);
  return (
    <section className="sb-ev">
      <div className="sb-ev-in">
        <Link className="sb-ev-more" href={`${baseUrl}/events`}>All events</Link>
        <div className="sb-ev-cols">
          <div className="sb-ev-about">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {event.photo ? <img className="sb-ev-photo" src={event.photo} alt={event.name} /> : null}
            <dl className="sb-ev-facts">
              <div><dt>When</dt><dd>{formatEventWhen(event.starts_at, event.ends_at)}</dd></div>
              {place ? <div><dt>Where</dt><dd>{place} {map ? <a href={map} target="_blank" rel="noreferrer">Open map</a> : null}</dd></div> : null}
            </dl>
            {event.description.trim() ? <p className="sb-ev-text">{event.description.trim()}</p> : null}
          </div>
          <div className="sb-ev-buy">
            {over ? <p className="sb-ev-note">This event is over. Thank you to everyone who came.</p>
              : event.tickets.length === 0 ? <p className="sb-ev-note">No ticket needed. Just come.</p>
              : <TicketForm event={event} siteId={siteId} pay={pay} />}
          </div>
        </div>
      </div>
    </section>
  );
}

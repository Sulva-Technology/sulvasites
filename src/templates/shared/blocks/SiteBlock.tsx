"use client";

import Link from "next/link";

import EditableText from "@/components/inline-editor/EditableText";
import type { BookingSection, EventsSection } from "@/lib/pageSchema";
import { blogThemeVars } from "@/templates/shared/blog/theme";
import BookingWidget from "@/templates/shared/booking/BookingWidget";
import { useSectionEditor } from "@/templates/shared/edit";
import EventList from "@/templates/shared/events/EventList";
import { useSiteBlocks } from "./SiteBlocks";
import "./blocks.css";

const SHOWN = 3;

/** "Upcoming events" or "Book now" on any page, in the design's own colours and headline font. */
export default function SiteBlock({ section, sectionIndex }: { section: EventsSection | BookingSection; sectionIndex: number }) {
  const data = useSiteBlocks();
  const { enabled, set } = useSectionEditor(section, sectionIndex);
  const isEvents = section.type === "events";
  const ready = isEvents ? !!data?.events.length : !!data?.booking;
  if (!data || (!ready && !enabled)) return null;

  return (
    <section className="sb-block" style={blogThemeVars(data.templateKey)} aria-label={section.title || (isEvents ? "Upcoming events" : "Book now")}>
      <div className="sb-block-in" data-form={!isEvents}>
        <header className="sb-block-head">
          <EditableText as="h2" value={section.title || (isEvents ? "Upcoming events" : "Book now")} placeholder="Title" onCommit={(title) => set({ title })} />
          {section.text || enabled ? <EditableText as="p" value={section.text ?? ""} placeholder="Add a line here if you like" multiline onCommit={(text) => set({ text })} /> : null}
        </header>
        {!ready ? (
          <p className="sb-block-empty">
            {isEvents
              ? "Your next events show here. Add one under Events in your dashboard. Visitors don't see this block until then."
              : "Your booking form shows here. Turn on online booking under Bookings in your dashboard. Visitors don't see this block until then."}
          </p>
        ) : isEvents ? (
          <>
            <EventList events={data.events.slice(0, SHOWN)} baseUrl={data.baseUrl} />
            {data.events.length > SHOWN ? <Link className="sb-ev-more" href={`${data.baseUrl}/events`}>See all events</Link> : null}
          </>
        ) : <BookingWidget siteId={data.siteId} settings={data.booking!.settings} resources={data.booking!.resources} />}
      </div>
    </section>
  );
}

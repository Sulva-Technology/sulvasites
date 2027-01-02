"use client";

import type { BookingSection, EventsSection } from "@/lib/pageSchema";

const inputCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-black";

/** The heading over the events or booking block. What is in the block is set on its own dashboard screen. */
export default function BlockEditor<S extends EventsSection | BookingSection>({ value, onChange }: { value: S; onChange: (next: S) => void }) {
  const events = value.type === "events";
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-sm font-medium text-gray-800">Title</span>
        <input className={inputCls} value={value.title ?? ""} onChange={(e) => onChange({ ...value, title: e.target.value })} placeholder={events ? "Upcoming events" : "Book now"} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-gray-800">A line under it (optional)</span>
        <textarea className={inputCls} rows={2} value={value.text ?? ""} onChange={(e) => onChange({ ...value, text: e.target.value })} />
      </label>
      <p className="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
        {events
          ? "Shows your next three events, with a link to the rest. Add events under Events in your dashboard. Visitors don't see this block while nothing is coming up."
          : "Shows your booking form. Choose what people can book under Bookings in your dashboard. Visitors don't see this block while online booking is off."}
      </p>
    </div>
  );
}

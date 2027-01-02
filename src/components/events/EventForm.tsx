"use client";

import { useState, type FormEvent } from "react";

import ImageField, { SiteImageProvider } from "@/components/page-editor/ImageField";
import { btnCls, btnGhostCls, inputCls, NairaInput, Notice } from "@/components/shop-admin/common";
import { eventSlug, eventTimes, MIN_PRICE_KOBO } from "@/lib/events/core";

export type TypeDraft = { /** Absent until saved. */ id?: string; key: string; name: string; note: string; price_kobo: number | null; capacity: string };
export type EventDraft = {
  id?: string; name: string; description: string; date: string; time: string; endDate: string; endTime: string;
  venue: string; address: string; photo: string; active: boolean; types: TypeDraft[];
};
/** What save_event (migration 053) takes. */
export type EventPayload = Record<string, unknown>;

let n = 0;
export const newType = (name = ""): TypeDraft => ({ key: `new${++n}`, name, note: "", price_kobo: null, capacity: "" });
export const blankEvent = (): EventDraft => ({
  name: "", description: "", date: "", time: "", endDate: "", endTime: "", venue: "", address: "", photo: "", active: true, types: [newType("Regular")],
});

/** Checks the form and shapes it for the database, or says what to put right. */
export function eventPayload(d: EventDraft): EventPayload | { error: string } {
  const times = eventTimes(d);
  if ("error" in times) return { error: times.error };
  const photo = d.photo.trim();
  if (photo && !/^https:\/\//.test(photo)) return { error: "Upload a photo, or use a link that starts with https://" };
  for (const t of d.types) {
    if (!t.name.trim()) return { error: "Give every ticket a name, for example Regular or VIP." };
    if (t.price_kobo && t.price_kobo < MIN_PRICE_KOBO) return { error: `${t.name.trim()}: a paid ticket costs at least ₦${MIN_PRICE_KOBO / 100}. Leave the price empty to make it free.` };
    if (t.capacity.trim() && !/^[1-9]\d{0,4}$|^100000$/.test(t.capacity.trim())) return { error: `${t.name.trim()}: enter how many there are, from 1 to 100,000, or leave it empty for no limit.` };
  }
  return {
    slug: eventSlug(d.name), name: d.name.trim(), description: d.description.trim(), ...times,
    venue: d.venue.trim(), address: d.address.trim(), photo: photo || null, active: d.active,
    types: d.types.map((t) => ({ id: t.id ?? null, name: t.name.trim(), note: t.note.trim(), price_kobo: t.price_kobo ?? 0, capacity: t.capacity.trim() ? Number(t.capacity) : null })),
  };
}

export default function EventForm({ siteId, initial, busy, onSave, onClose }: {
  siteId: string; initial: EventDraft; busy: boolean; onSave: (id: string | undefined, payload: EventPayload) => void; onClose: () => void;
}) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState("");
  const [otherDay, setOtherDay] = useState(!!initial.endDate);
  const set = (p: Partial<EventDraft>) => setD((x) => ({ ...x, ...p }));
  const setType = (key: string, p: Partial<TypeDraft>) => set({ types: d.types.map((t) => (t.key === key ? { ...t, ...p } : t)) });

  function submit(e: FormEvent) {
    e.preventDefault();
    const payload = eventPayload(d);
    if ("error" in payload) return setError(String(payload.error));
    setError("");
    onSave(d.id, payload);
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" aria-label={d.id ? "Edit event" : "New event"}>
      <label className="text-sm sm:col-span-2">Event name<input className={inputCls} required maxLength={140} value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Harvest Thanksgiving" /></label>
      <label className="text-sm">Date<input className={inputCls} type="date" required value={d.date} onChange={(e) => set({ date: e.target.value })} /></label>
      <label className="text-sm">Starts<input className={inputCls} type="time" required value={d.time} onChange={(e) => set({ time: e.target.value })} /></label>
      <label className="text-sm">Ends (optional)<input className={inputCls} type="time" value={d.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
      {otherDay ? (
        <label className="text-sm">Last day<input className={inputCls} type="date" min={d.date || undefined} value={d.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>
      ) : (
        <div className="flex items-end"><button type="button" className={btnGhostCls} onClick={() => setOtherDay(true)}>It runs for more than a day</button></div>
      )}
      <label className="text-sm">Venue<input className={inputCls} maxLength={200} value={d.venue} onChange={(e) => set({ venue: e.target.value })} placeholder="Main auditorium" /></label>
      <label className="text-sm">Address<input className={inputCls} maxLength={300} value={d.address} onChange={(e) => set({ address: e.target.value })} placeholder="12 Allen Avenue, Ikeja" /></label>
      <label className="text-sm sm:col-span-2">About the event<textarea className={inputCls} rows={5} maxLength={5000} value={d.description} onChange={(e) => set({ description: e.target.value })} /></label>
      <div className="sm:col-span-2">
        <SiteImageProvider siteId={siteId}>
          <ImageField label="Photo or flyer (optional)" value={d.photo} onChange={(photo) => set({ photo })} />
        </SiteImageProvider>
      </div>

      <fieldset className="grid gap-3 sm:col-span-2">
        <legend className="text-sm font-medium">Tickets</legend>
        {d.types.length === 0 ? <p className="text-sm text-koi-ink/60">No tickets: the page just announces the event.</p> : null}
        {d.types.map((t, i) => (
          <div key={t.key} className="grid gap-3 rounded-2xl bg-koi-paper p-4 sm:grid-cols-[2fr_1fr_1fr]" role="group" aria-label={`Ticket ${i + 1}`}>
            <label className="text-sm">Ticket name<input className={inputCls} required maxLength={80} value={t.name} onChange={(e) => setType(t.key, { name: e.target.value })} placeholder="VIP" /></label>
            <label className="text-sm">Price (₦)<NairaInput valueKobo={t.price_kobo} onChange={(price_kobo) => setType(t.key, { price_kobo })} placeholder="Free" /></label>
            <label className="text-sm">How many<input className={inputCls} inputMode="numeric" value={t.capacity} onChange={(e) => setType(t.key, { capacity: e.target.value })} placeholder="No limit" /></label>
            <label className="text-sm sm:col-span-2">What it includes (optional)<input className={inputCls} maxLength={200} value={t.note} onChange={(e) => setType(t.key, { note: e.target.value })} placeholder="Front row seat and a drink" /></label>
            <div className="flex items-end"><button type="button" className={btnGhostCls} onClick={() => set({ types: d.types.filter((x) => x.key !== t.key) })}>Remove</button></div>
          </div>
        ))}
        {d.types.length < 20 ? <div><button type="button" className={btnGhostCls} onClick={() => set({ types: [...d.types, newType()] })}>Add a ticket</button></div> : null}
      </fieldset>

      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={d.active} onChange={(e) => set({ active: e.target.checked })} /> Show on the website</label>
      {error ? <div className="sm:col-span-2"><Notice kind="error">{error}</Notice></div> : null}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className={btnCls} disabled={busy}>{busy ? "Saving…" : "Save event"}</button>
        <button type="button" className={btnGhostCls} onClick={onClose}>Close</button>
      </div>
    </form>
  );
}

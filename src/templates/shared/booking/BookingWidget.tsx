"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from "react";

import { addDays, depositKobo, formatNaira, formatWhen, lagosDate, type BookingKind, type BookingResource, type BookingSettings } from "@/lib/booking/core";
import { InboxHoneypot } from "@/templates/shared/inbox";
import "./booking.css";

type Result = {
  reference?: string;
  name?: string;
  kind?: BookingKind;
  startsAt?: string;
  endsAt?: string;
  status?: string;
  paymentStatus?: string;
  needsRefund?: boolean;
};

const noSubscribe = () => () => {};
const PREVIEW = "This is a preview, so bookings are not sent.";

/**
 * The booking form every design shows on /book. Colours and fonts come from the `--sb-*` variables,
 * so it matches whichever template it sits in. `siteId` is absent in sample previews.
 */
export default function BookingWidget({
  siteId,
  settings,
  resources,
  style,
}: {
  siteId?: string;
  settings: BookingSettings;
  resources: BookingResource[];
  style?: CSSProperties;
}) {
  const [id, setId] = useState(resources[0]?.id ?? "");
  const [date, setDate] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [time, setTime] = useState("");
  const [units, setUnits] = useState(1);
  const [times, setTimes] = useState<{ key: string; list: string[] } | null>(null);
  const [rooms, setRooms] = useState<{ key: string; nights: number; left: Record<string, number> } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Result | null>(null);
  const [refresh, setRefresh] = useState(0);

  const resource = resources.find((r) => r.id === id) ?? resources[0];
  const isRoom = resource?.kind === "room";
  // Set after mount: the server and the visitor may disagree about "today".
  const today = useSyncExternalStore(noSubscribe, () => lagosDate(Date.now()), () => "");

  // Back from Paystack: /book?ref=BK-...
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (!ref || !siteId) return;
    fetch(`/api/sites/${siteId}/bookings/${encodeURIComponent(ref)}`)
      .then(async (res) => {
        const data = await res.json();
        if (res.ok) setDone(data as Result);
        else setError(typeof data?.error === "string" ? data.error : "");
      })
      .catch(() => setError("We couldn't check your booking just now. Please refresh in a moment."));
  }, [siteId]);

  const slotKey = !isRoom && date ? `${id}|${date}|${refresh}` : "";
  useEffect(() => {
    if (!slotKey || !siteId) return;
    let live = true;
    fetch(`/api/sites/${siteId}/bookings?resource=${id}&date=${date}`)
      .then((r) => r.json())
      .then((d) => live && setTimes({ key: slotKey, list: Array.isArray(d.times) ? d.times : [] }))
      .catch(() => live && setTimes({ key: slotKey, list: [] }));
    return () => {
      live = false;
    };
  }, [slotKey, siteId, id, date]);

  const stayKey = isRoom && date && checkOut > date ? `${date}|${checkOut}|${refresh}` : "";
  useEffect(() => {
    if (!stayKey || !siteId) return;
    let live = true;
    fetch(`/api/sites/${siteId}/bookings?date=${date}&checkOut=${checkOut}`)
      .then((r) => r.json())
      .then((d) => live && d.left && setRooms({ key: stayKey, nights: d.nights, left: d.left }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [stayKey, siteId, date, checkOut]);

  if (!resource) return null;

  const openTimes = times && times.key === slotKey ? times.list : null;
  const stay = rooms && rooms.key === stayKey ? rooms : null;
  const left = stay ? (stay.left[resource.id] ?? 0) : null;
  const nights = date && checkOut > date ? Math.round((Date.parse(checkOut) - Date.parse(date)) / 86_400_000) : 0;
  const total = resource.price_kobo * (isRoom ? Math.max(1, nights) * units : 1);
  const deposit = depositKobo(total, settings.deposit_percent);
  const canSubmit = !sending && (isRoom ? nights > 0 && (left === null || left >= units) : Boolean(time));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!siteId) return setError(PREVIEW);
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "");
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/sites/${siteId}/bookings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resourceId: resource!.id,
          date,
          ...(isRoom ? { checkOut, units } : { time }),
          guests: Number(value("guests") || 1),
          name: value("name"),
          phone: value("phone"),
          email: value("email"),
          note: value("note"),
          website: value("website"),
          returnUrl: window.location.href,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "We couldn't complete your booking. Please try again.");
        setTime("");
        setRefresh((n) => n + 1);
      } else if (data.authorizationUrl) {
        window.location.assign(data.authorizationUrl);
        return;
      } else {
        setDone({
          reference: data.reference,
          name: resource!.name,
          status: data.status,
        });
      }
    } catch {
      setError("We couldn't complete your booking. Please try again.");
    }
    setSending(false);
  }

  if (done) {
    const paid = done.paymentStatus === "paid";
    const waiting = done.paymentStatus === "unpaid";
    const title = done.needsRefund
      ? "That time was taken while you were paying"
      : done.status === "cancelled"
        ? "This booking was cancelled"
        : waiting
          ? "We haven't received your payment"
          : done.status === "confirmed"
            ? "You're booked"
            : "Request received";
    return (
      <section className="sb-book" style={style}>
        <div className="sb-book-card" role="status">
          <h2>{title}</h2>
          {done.name ? <p>{done.name}{done.startsAt && done.endsAt && done.kind ? `, ${formatWhen(done.kind, done.startsAt, done.endsAt)}` : ""}</p> : null}
          {done.needsRefund ? <p>Your payment will be refunded. Please contact us with the reference below.</p> : null}
          {!done.needsRefund && done.status === "pending" && !waiting ? <p>{paid ? "Your deposit is in. " : ""}We&apos;ll confirm your booking shortly.</p> : null}
          {done.reference ? <p>Reference: <strong>{done.reference}</strong></p> : null}
          <button type="button" className="sb-book-btn" onClick={() => window.location.assign(window.location.pathname)}>
            Make another booking
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="sb-book" style={style}>
      <form className="sb-book-card" onSubmit={submit}>
        <InboxHoneypot />
        <fieldset className="sb-book-options">
          <legend>{isRoom ? "Choose a room" : "Choose what you're booking"}</legend>
          {resources.map((r) => (
            <label key={r.id} className="sb-book-option" data-on={r.id === resource.id}>
              <input type="radio" name="resource" checked={r.id === resource.id} onChange={() => { setId(r.id); setTime(""); setUnits(1); setError(""); }} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.photo ? <img src={r.photo} alt="" loading="lazy" /> : null}
              <span className="sb-book-name">{r.name}</span>
              {r.description ? <span className="sb-book-desc">{r.description}</span> : null}
              <span className="sb-book-meta">
                {r.price_kobo > 0 ? formatNaira(r.price_kobo) : "Price on request"}
                {r.kind === "room" ? `${r.price_kobo > 0 ? " per night" : ""} · sleeps ${r.max_guests}` : ` · ${r.duration_minutes} min`}
                {stay && r.kind === "room" ? ((stay.left[r.id] ?? 0) > 0 ? ` · ${stay.left[r.id]} left` : " · fully booked") : ""}
              </span>
            </label>
          ))}
        </fieldset>

        <div className="sb-book-row">
          <label>
            {isRoom ? "Check in" : "Date"}
            <input type="date" required min={today} max={today ? addDays(today, settings.window_days) : undefined} value={date}
              onChange={(e) => { setDate(e.target.value); setTime(""); }} />
          </label>
          {isRoom ? (
            <label>
              Check out
              <input type="date" required min={date ? addDays(date, 1) : today} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
            </label>
          ) : null}
          {isRoom && resource.capacity > 1 ? (
            <label>
              Rooms
              <input type="number" min={1} max={Math.min(20, resource.capacity)} value={units} onChange={(e) => setUnits(Math.max(1, Number(e.target.value) || 1))} />
            </label>
          ) : null}
          {resource.max_guests > 1 ? (
            <label>
              Guests
              <input type="number" name="guests" min={1} max={resource.max_guests * units} defaultValue={1} />
            </label>
          ) : null}
        </div>
        {isRoom ? <p className="sb-book-hint">Check in from {settings.check_in_time}, check out by {settings.check_out_time}.</p> : null}

        {!isRoom && date ? (
          <fieldset className="sb-book-times">
            <legend>Time</legend>
            {!siteId ? <p className="sb-book-hint">Free times show on the live website.</p> : null}
            {siteId && openTimes === null ? <p className="sb-book-hint">Checking free times…</p> : null}
            {openTimes?.length === 0 ? <p className="sb-book-hint">Nothing free that day. Try another date.</p> : null}
            {openTimes?.map((t) => (
              <button key={t} type="button" className="sb-book-time" aria-pressed={t === time} onClick={() => setTime(t)}>{t}</button>
            ))}
          </fieldset>
        ) : null}

        <div className="sb-book-row">
          <label>Your name<input name="name" autoComplete="name" required maxLength={120} /></label>
          <label>Phone<input name="phone" type="tel" autoComplete="tel" required maxLength={20} /></label>
          <label>{deposit > 0 ? "Email" : "Email (optional, for your confirmation)"}<input name="email" type="email" autoComplete="email" required={deposit > 0} maxLength={254} /></label>
        </div>
        <label>Anything we should know? (optional)<textarea name="note" rows={3} maxLength={1000} /></label>

        {total > 0 ? (
          <p className="sb-book-total">
            Total <strong>{formatNaira(total)}</strong>
            {isRoom && nights > 0 ? ` for ${nights} ${nights === 1 ? "night" : "nights"}` : ""}
            {deposit > 0 ? ` · pay ${formatNaira(deposit)} now` : ""}
          </p>
        ) : null}
        {settings.policy ? <p className="sb-book-hint">{settings.policy}</p> : null}
        {error ? <p className="sb-book-error" role="alert">{error}</p> : null}
        <button type="submit" className="sb-book-btn" disabled={!canSubmit}>
          {sending ? "Please wait…" : deposit > 0 ? "Pay deposit and book" : "Book now"}
        </button>
      </form>
    </section>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { formatNaira } from "@/lib/booking/core";
import { MAX_PER_ORDER, maxOf, soldOut, type EventPay, type SiteEvent } from "@/lib/events/core";
import { InboxHoneypot } from "@/templates/shared/inbox";

const FAILED = "We couldn't get your tickets. Please try again.";

/** Pick tickets, leave a name, and pay (or not, when they are free). */
export default function TicketForm({ event, siteId, pay }: { event: SiteEvent; siteId?: string; pay: EventPay }) {
  const router = useRouter();
  const open = event.tickets.filter((t) => t.left !== 0);
  const [picked, setPicked] = useState<Record<string, number>>(open.length === 1 ? { [open[0]!.id]: 1 } : {});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [chat, setChat] = useState<{ next: string; whatsapp: string; reference: string } | null>(null);

  const qty = (id: string) => picked[id] ?? 0;
  const count = event.tickets.reduce((n, t) => n + qty(t.id), 0);
  const total = event.tickets.reduce((n, t) => n + qty(t.id) * t.price_kobo, 0);
  const byCard = total > 0 && pay === "card";
  const blocked = total > 0 && !pay;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!siteId) return setError("This is a preview, so tickets are not sent.");
    const form = new FormData(e.currentTarget);
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/sites/${siteId}/events/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          eventId: event.id, expectedKobo: total, returnUrl: window.location.href,
          lines: event.tickets.filter((t) => qty(t.id) > 0).map((t) => ({ typeId: t.id, quantity: qty(t.id) })),
          name: form.get("name"), phone: form.get("phone"), email: form.get("email"), website: form.get("website"),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; changed?: boolean; next?: string; whatsapp?: string | null; reference?: string };
      if (res.ok && data.next) {
        if (data.whatsapp) setChat({ next: data.next, whatsapp: data.whatsapp, reference: data.reference ?? "" });
        else return window.location.assign(data.next);
      } else {
        setError(data.error || FAILED);
        // Someone else took some: fetch what is left and let them pick again.
        if (data.changed) {
          setPicked({});
          router.refresh();
        }
      }
    } catch {
      setError(FAILED);
    }
    setSending(false);
  }

  if (chat) {
    return (
      <div className="sb-ev-form" role="status">
        <h2>One step left</h2>
        <p>Send the message on WhatsApp to pay. Your tickets appear on your ticket page once the payment is confirmed.</p>
        <a className="sb-ev-btn" href={chat.whatsapp} target="_blank" rel="noreferrer">Open WhatsApp</a>
        <a className="sb-ev-more" href={chat.next}>Your ticket page</a>
        <p className="sb-ev-hint">Reference: {chat.reference}</p>
      </div>
    );
  }

  return (
    <form className="sb-ev-form" onSubmit={submit}>
      <InboxHoneypot />
      <h2>Tickets</h2>
      <ul className="sb-ev-types">
        {event.tickets.map((t) => {
          const n = qty(t.id);
          const max = Math.min(maxOf(t), n + MAX_PER_ORDER - count);
          const step = (by: number) => { setPicked({ ...picked, [t.id]: Math.max(0, Math.min(max, n + by)) }); setError(""); };
          return (
            <li key={t.id} data-gone={t.left === 0 || undefined}>
              <span>
                <b>{t.name}</b>
                <span>{t.price_kobo ? formatNaira(t.price_kobo) : "Free"}{t.left !== null && t.left > 0 && t.left <= 10 ? ` · ${t.left} left` : ""}</span>
                {t.note ? <small>{t.note}</small> : null}
              </span>
              {t.left === 0 ? <span className="sb-ev-gone">Sold out</span> : (
                <span className="sb-ev-step">
                  <button type="button" aria-label={`One less ${t.name}`} disabled={n === 0} onClick={() => step(-1)}>−</button>
                  <output aria-label={`${t.name} tickets`}>{n}</output>
                  <button type="button" aria-label={`One more ${t.name}`} disabled={n >= max} onClick={() => step(1)}>+</button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {soldOut(event.tickets) ? <p className="sb-ev-hint">Every ticket is gone.</p> : (
        <>
          <label>Your name<input name="name" autoComplete="name" required maxLength={120} /></label>
          <label>Phone<input name="phone" type="tel" autoComplete="tel" required maxLength={20} /></label>
          <label>{byCard ? "Email" : "Email (optional, so we can send your tickets)"}<input name="email" type="email" autoComplete="email" required={byCard} maxLength={254} /></label>
          {total > 0 ? <p className="sb-ev-total"><span>Total</span><b>{formatNaira(total)}</b></p> : null}
          {blocked ? <p className="sb-ev-hint">These tickets aren&apos;t sold online yet. Please contact us to buy.</p> : null}
          {error ? <p className="sb-ev-error" role="alert">{error}</p> : null}
          <button type="submit" className="sb-ev-btn" disabled={sending || count === 0 || blocked}>
            {sending ? "Please wait…" : count === 0 ? "Choose your tickets" : total === 0 ? (count === 1 ? "Get my ticket" : "Get my tickets") : byCard ? `Pay ${formatNaira(total)}` : "Reserve and pay on WhatsApp"}
          </button>
        </>
      )}
    </form>
  );
}

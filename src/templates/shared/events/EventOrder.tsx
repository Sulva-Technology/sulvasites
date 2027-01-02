"use client";

import { useEffect, useState } from "react";

import { formatNaira } from "@/lib/booking/core";
import { formatEventWhen } from "@/lib/events/core";
import { showCode } from "@/lib/shop/tickets";
import type { OrderStatus } from "@/lib/shop/types";
import { pollOrder, type VerifyResult } from "@/lib/shop/verifyClient";
import { buildTelLink, buildWhatsAppLink } from "@/templates/shared/links";
import TicketQr from "./TicketQr";
import "./events.css";

const COPY: Record<OrderStatus["payment"], { title: string; text: string }> = {
  paid: { title: "You're going", text: "Show a code at the door. Save this page so you have it with you." },
  pending: { title: "Waiting for your payment", text: "If you are paying on WhatsApp, your tickets appear here once the payment is confirmed. Keep this page." },
  failed: { title: "Your payment did not go through", text: "You have not been charged for these tickets. You can try again." },
  cancelled: { title: "These tickets were cancelled", text: "If you think this is a mistake, contact us with your reference." },
  refund_pending: { title: "These tickets need a refund", text: "Your payment came through, but the order was cancelled. Contact us with your reference." },
  refunded: { title: "Your tickets were refunded", text: "They no longer work at the door." },
};

/** Where a buyer lands after paying, and comes back to at the door: one QR code for each guest. */
export default function EventOrder({ siteId, reference, baseUrl, profile, sample }: {
  siteId: string; reference: string; baseUrl: string;
  profile: { phone?: string | null; whatsapp?: string | null };
  /** Previews show made-up tickets. */
  sample?: OrderStatus;
}) {
  const [result, setResult] = useState<VerifyResult | null>(sample ? { ok: true, order: sample } : null);
  const [run, setRun] = useState(0);
  const [polling, setPolling] = useState(!sample);
  useEffect(() => {
    if (sample) return;
    const ctrl = new AbortController();
    void pollOrder(siteId, reference, { signal: ctrl.signal, onUpdate: (r) => { if (!ctrl.signal.aborted) setResult(r); } })
      .finally(() => { if (!ctrl.signal.aborted) setPolling(false); });
    return () => ctrl.abort();
  }, [siteId, reference, run, sample]);

  const order = result?.ok ? result.order : null;
  const copy = order ? COPY[order.payment] : null;
  const first = order?.tickets[0];
  const missing = result && !result.ok && result.notFound;
  const failed = result && !result.ok && !result.notFound && !polling;

  return (
    <section className="sb-ev">
      <div className="sb-ev-in">
        <div className="sb-ev-order" role="status" aria-live="polite">
          <h2>{missing ? "We couldn't find these tickets" : failed ? "We couldn't check your tickets" : copy ? copy.title : "Checking your tickets"}</h2>
          <p>{missing ? "Check the link. If you have paid, contact us with your reference." : failed ? result.error
            : order?.payment === "pending" && polling ? "Checking your payment. This usually takes a few seconds." : copy?.text ?? "One moment."}</p>
          {order?.payment === "paid" && first?.startsAt ? (
            <p className="sb-ev-order-when"><b>{first.event}</b><br />{formatEventWhen(first.startsAt, first.endsAt)}{first.place ? <><br />{first.place}</> : null}</p>
          ) : null}
        </div>

        {order?.tickets.length ? (
          <ul className="sb-ev-passes" aria-label="Your tickets">
            {order.tickets.map((t) => (
              <li key={t.code} data-used={t.checkedIn || undefined}>
                <TicketQr className="sb-ev-qr" value={t.link} label={`QR code for ticket ${showCode(t.code)}`} />
                <b>{t.tier ?? t.event}</b>
                {t.quantity > 1 ? <span>Guest {t.seat} of {t.quantity}</span> : null}
                <code>{showCode(t.code)}</code>
                {t.checkedIn ? <span>Used at the door</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="sb-ev-order">
          {order ? (
            <ul className="sb-ev-sum">
              {order.items.map((it, i) => <li key={i}><span>{it.quantity} × {it.variantLabel ?? it.name}</span><b>{it.lineTotalKobo ? formatNaira(it.lineTotalKobo) : "Free"}</b></li>)}
            </ul>
          ) : null}
          <p className="sb-ev-hint">Reference: {reference}</p>
          <p className="sb-ev-links">
            {order?.payment === "paid" ? <button type="button" className="sb-ev-btn" onClick={() => window.print()}>Print or save</button> : null}
            {!polling && !missing && (failed || order?.payment === "pending") ? <button type="button" className="sb-ev-btn" onClick={() => { setPolling(true); setRun((n) => n + 1); }}>Check again</button> : null}
            <a className="sb-ev-more" href={`${baseUrl}/events`}>{order?.payment === "failed" ? "Try again" : "All events"}</a>
            {profile.whatsapp ? <a className="sb-ev-more" href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer">WhatsApp us</a>
              : profile.phone ? <a className="sb-ev-more" href={buildTelLink(profile.phone)}>Call us</a> : null}
          </p>
        </div>
      </div>
    </section>
  );
}

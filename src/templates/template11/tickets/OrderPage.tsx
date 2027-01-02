"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import type { OrderStatus } from "@/lib/shop/types";
import { pollOrder, type VerifyResult } from "@/lib/shop/verifyClient";
import { buildEmailLink, buildTelLink, buildWhatsAppLink } from "@/templates/shared/links";
import { ticketsHref, useT11 } from "../ctx";
import TicketQr from "@/templates/shared/events/TicketQr";
import { showCode } from "@/lib/shop/tickets";
import { Barcode, IconAlert, IconCheck, IconClock } from "../icons";

const COPY: Record<OrderStatus["payment"], { title: string; icon: "ok" | "wait" | "bad" }> = {
  paid: { title: "You're on the list", icon: "ok" },
  pending: { title: "Confirming your payment", icon: "wait" },
  failed: { title: "Your payment did not go through", icon: "bad" },
  cancelled: { title: "This booking was cancelled", icon: "bad" },
  refund_pending: { title: "We could not complete this booking", icon: "bad" },
  refunded: { title: "Your tickets were refunded", icon: "bad" },
};

/**
 * Ticket confirmation after Paystack redirects back. Polls until the payment state is final, then shows
 * the order reference as the ticket to show at the door. The bag is cleared once payment is confirmed.
 */
export default function OrderPage({ reference }: { reference: string }) {
  const { shop, baseUrl, cart, profile } = useT11();
  const siteId = shop?.siteId ?? "";
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [polling, setPolling] = useState(true);
  const [run, setRun] = useState(0);
  const cleared = useRef(false);

  const clearCart = cart.clear;
  useEffect(() => {
    const ctrl = new AbortController();
    pollOrder(siteId, reference, {
      signal: ctrl.signal,
      onUpdate: (r) => {
        if (!ctrl.signal.aborted) setResult(r);
      },
    }).finally(() => {
      if (!ctrl.signal.aborted) setPolling(false);
    });
    return () => ctrl.abort();
  }, [siteId, reference, run]);

  const order = result?.ok ? result.order : null;
  const paid = order?.payment === "paid";
  useEffect(() => {
    if (paid && !cleared.current) {
      cleared.current = true;
      clearCart();
    }
  }, [paid, clearCart]);

  const recheck = useCallback(() => {
    setPolling(true);
    setRun((n) => n + 1);
  }, []);

  const notFound = result && !result.ok && result.notFound;
  const errorText = result && !result.ok && !result.notFound ? result.error : null;
  const state = order ? COPY[order.payment] : null;
  const count = order?.items.reduce((n, it) => n + it.quantity, 0) ?? 0;

  const contacts = (
    <p className="t11-tk-fine t11-tk-center">
      {[
        profile.whatsapp ? (
          <a key="wa" href={buildWhatsAppLink(profile.whatsapp)} target="_blank" rel="noreferrer">
            WhatsApp us
          </a>
        ) : null,
        profile.phone ? (
          <a key="tel" href={buildTelLink(profile.phone)}>
            {profile.phone}
          </a>
        ) : null,
        profile.email ? (
          <a key="mail" href={buildEmailLink(profile.email)}>
            {profile.email}
          </a>
        ) : null,
      ]
        .filter(Boolean)
        .flatMap((el, i) => (i ? [" · ", el] : [el]))}
    </p>
  );

  const icon = (kind: "ok" | "wait" | "bad") => (
    <span className="t11-tk-order-ico" data-kind={kind}>
      {kind === "ok" ? <IconCheck size={30} /> : kind === "wait" ? <IconClock size={30} /> : <IconAlert size={30} />}
    </span>
  );

  return (
    <section className="t11-section t11-tk-page">
      <div className="t11-container t11-tk-order">
        <div className="t11-tk-order-card" role="status" aria-live="polite" aria-atomic="true" data-state={order?.payment ?? (notFound ? "failed" : "pending")}>
          {notFound ? (
            <>
              {icon("bad")}
              <h1 className="t11-h2">We could not find this booking</h1>
              <p className="t11-muted">Check the link or reference. If you have paid, contact us with your reference.</p>
              {contacts}
            </>
          ) : state && order ? (
            <>
              {icon(state.icon)}
              <h1 className="t11-h2">{state.title}</h1>
              {order.payment === "paid" ? (
                <p className="t11-muted">
                  {order.firstName ? `${order.firstName}, your` : "Your"} {count === 1 ? "ticket is" : `${count} tickets are`} confirmed.{" "}
                  {order.tickets.length > 0
                    ? order.tickets.length > 1 ? "Each guest shows one code at the door. Save this page or send them theirs." : "Show this code at the door. Save this page so you have it with you."
                    : "Show this reference at the door."}
                </p>
              ) : order.payment === "pending" ? (
                <p className="t11-muted">
                  {polling
                    ? "Checking with Paystack. This usually takes a few seconds."
                    : "We have not received confirmation yet. If you completed payment, it can take a little longer."}
                </p>
              ) : order.payment === "failed" ? (
                <p className="t11-muted">The payment was not completed, so no tickets were booked. Your tickets are still in your bag so you can try again.</p>
              ) : order.payment === "refunded" ? (
                <p className="t11-muted">The organiser has recorded a refund for these tickets.</p>
              ) : order.payment === "cancelled" ? (
                <p className="t11-muted">This booking was cancelled. If you think this is a mistake, contact us with your reference.</p>
              ) : (
                <p className="t11-muted">
                  Your payment came through but we could not complete the booking, so it needs to be refunded. Please contact us with your
                  reference.
                </p>
              )}

              {order.tickets.length > 0 ? (
                <ul className="t11-tk-passes" aria-label="Your tickets">
                  {order.tickets.map((t) => (
                    <li key={t.code} className="t11-tk-pass" data-used={t.checkedIn}>
                      <TicketQr className="t11-tk-qr" value={t.link} label={`QR code for ticket ${showCode(t.code)}`} />
                      <div>
                        <b>{t.event}</b>
                        <small>{[t.tier, t.quantity > 1 ? `Guest ${t.seat} of ${t.quantity}` : ""].filter(Boolean).join(" · ")}</small>
                        <code>{showCode(t.code)}</code>
                        {t.checkedIn ? <small>Used at the door</small> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="t11-tk-stub" data-paid={paid}>
                <div>
                  <span className="t11-tk-stub-label">{paid ? "Admit" : "Reference"}</span>
                  <b className="t11-tk-stub-ref">{reference}</b>
                  {paid ? (
                    <span className="t11-tk-stub-label">
                      {count} {count === 1 ? "guest" : "guests"} · {profile.business_name}
                    </span>
                  ) : null}
                </div>
                <Barcode className="t11-tk-stub-code" />
              </div>

              {order.items.length > 0 ? (
                <>
                  <ul className="t11-tk-order-items" aria-label="Tickets in this booking">
                    {order.items.map((it, i) => (
                      <li key={i}>
                        <span>
                          {it.name}
                          {it.variantLabel ? <small> {it.variantLabel}</small> : null}
                          <small> × {it.quantity}</small>
                        </span>
                        <b>{formatNaira(it.lineTotalKobo)}</b>
                      </li>
                    ))}
                  </ul>
                  <p className="t11-tk-sum">
                    <span>Total</span>
                    <b>{formatNaira(order.totalKobo)}</b>
                  </p>
                </>
              ) : null}

              <div className="t11-actions t11-actions-center" data-nosnippet>
                {paid ? (
                  <button type="button" className="t11-btn t11-btn-ghost" onClick={() => window.print()}>
                    Print or save
                  </button>
                ) : null}
                {order.payment === "pending" && !polling ? (
                  <button type="button" className="t11-btn" onClick={recheck}>
                    Check again
                  </button>
                ) : null}
                {order.payment === "failed" ? (
                  <Link className="t11-btn" href={`${ticketsHref(baseUrl)}/checkout`}>
                    Try again
                  </Link>
                ) : null}
                <Link className={paid ? "t11-btn" : "t11-btn t11-btn-ghost"} href={ticketsHref(baseUrl)}>
                  More events
                </Link>
              </div>
              {order.payment === "refund_pending" || order.payment === "cancelled" || order.payment === "pending" ? contacts : null}
            </>
          ) : errorText ? (
            <>
              {icon("bad")}
              <h1 className="t11-h2">We could not check this booking</h1>
              <p className="t11-muted">{errorText}</p>
              <div className="t11-actions t11-actions-center" data-nosnippet>
                <button type="button" className="t11-btn" onClick={recheck} disabled={polling}>
                  {polling ? "Checking" : "Try again"}
                </button>
              </div>
            </>
          ) : (
            <>
              {icon("wait")}
              <h1 className="t11-h2">Confirming your payment</h1>
              <p className="t11-muted">Checking with Paystack. This usually takes a few seconds.</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

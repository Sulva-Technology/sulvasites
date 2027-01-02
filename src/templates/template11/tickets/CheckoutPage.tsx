"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";

import { startCheckout } from "@/lib/shop/checkoutClient";
import { useCheckoutDraft } from "@/lib/shop/useCheckoutDraft";
import { parseCheckoutBody, parseCustomerEmail, parseCustomerName, parseCustomerPhone } from "@/lib/shop/checkoutInput";
import { formatNaira } from "@/lib/shop/money";
import { cardCheckoutOpen, orderWhatsApp } from "@/lib/shop/checkoutMode";
import { ticketsHref, useT11 } from "../ctx";
import { IconArrow, IconTicket } from "../icons";
import BagLines, { type LineProblem } from "./BagLines";
import { useBag } from "./useBag";
import WhatsAppTicketButton from "./WhatsAppTicketButton";

type Field = "name" | "email" | "phone" | "notes";
type Errors = Partial<Record<Field, string>>;

const NOTES_MAX = 500;
// Free text may contain tabs/newlines but no other control characters (same rule as the server).
const TEXT_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <span id={id} className="t11-tk-error" role="alert">
      {message}
    </span>
  ) : null;
}

/**
 * Ticket checkout: the buyer's details (the name on the guest list), then Paystack. Tickets are
 * collected at the door, so there is no address or delivery step. Validation mirrors the server's.
 */
export default function CheckoutPage() {
  const { baseUrl, shop, cart, profile } = useT11();
  const { rows, subtotal, blocked, ready } = useBag();
  const formRef = useRef<HTMLFormElement>(null);
  const draft = useCheckoutDraft(shop?.siteId);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<number, LineProblem>>({});
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  if (!shop) return null;
  const card = cardCheckoutOpen(shop.settings.checkoutMode);
  const canWhatsApp = orderWhatsApp(shop.settings, profile.whatsapp) !== null;
  const count = rows.reduce((n, r) => n + r.line.quantity, 0);

  const formDetails = () => {
    const data = formRef.current ? new FormData(formRef.current) : null;
    const get = (k: string) => String(data?.get(k) ?? "");
    return { name: get("name"), phone: get("phone"), email: get("email"), address: null, notes: get("notes") };
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !card) return;
    setFormError(null);
    setProblems({});
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? "");

    const errs: Errors = {};
    const name = parseCustomerName(get("name"));
    if (!name.ok) errs.name = name.error;
    const email = parseCustomerEmail(get("email"));
    if (!email.ok) errs.email = email.error;
    const phone = parseCustomerPhone(get("phone"));
    if (!phone.ok) errs.phone = phone.error;
    const notes = get("notes").trim();
    if (notes.length > NOTES_MAX || TEXT_CONTROL_RE.test(notes)) errs.notes = `Guest names must be at most ${NOTES_MAX} characters.`;
    setErrors(errs);
    const first = (["name", "email", "phone", "notes"] as Field[]).find((f) => errs[f]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (blocked) {
      setFormError("Some tickets in your bag are no longer available. Update your tickets to continue.");
      return;
    }

    const payload = {
      lines: cart.lines,
      customer: { name: get("name"), email: get("email"), phone: get("phone") },
      deliveryMethod: "pickup" as const,
      address: null,
      notes: notes || null,
    };
    const check = parseCheckoutBody(payload);
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setBusy(true);
    const res = await startCheckout(shop.siteId, payload);
    if (res.ok) {
      draft.clear();
      setRedirecting(true); // the browser is being sent to Paystack
      return;
    }
    setBusy(false);
    setFormError(res.error);
    if (res.problems?.length) {
      const map: Record<number, LineProblem> = {};
      for (const p of res.problems) map[p.lineIndex] = { reason: p.reason, available: p.available };
      setProblems(map);
    }
  };

  const head = (
    <header className="t11-tk-page-head">
      <nav className="t11-crumbs" aria-label="Breadcrumb">
        <Link href={ticketsHref(baseUrl)}>Tickets</Link>
        <span aria-hidden="true">✦</span>
        <Link href={`${ticketsHref(baseUrl)}/cart`}>Your tickets</Link>
        <span aria-hidden="true">✦</span>
        <span aria-current="page">Checkout</span>
      </nav>
      <h1 className="t11-h1">Checkout</h1>
    </header>
  );

  if (!ready || rows.length === 0) {
    return (
      <section className="t11-section t11-tk-page">
        <div className="t11-container">
          {head}
          {!ready ? (
            <p className="t11-muted" role="status">
              Loading your tickets
            </p>
          ) : (
            <div className="t11-tk-empty">
              <span className="t11-tk-empty-ico" aria-hidden="true">
                <IconTicket size={34} />
              </span>
              <p className="t11-tk-empty-title">No tickets yet</p>
              <Link className="t11-btn t11-btn-lg" href={ticketsHref(baseUrl)}>
                See events
              </Link>
            </div>
          )}
        </div>
      </section>
    );
  }

  const desc = (f: Field) => (errors[f] ? `t11-err-${f}` : undefined);

  return (
    <section className="t11-section t11-tk-page">
      <div className="t11-container">
        {head}
        <div className="t11-tk-layout">
          <form ref={formRef} className="t11-form t11-tk-checkout" onSubmit={onSubmit} noValidate aria-label="Checkout">
            <div className="t11-form-title">
              <h3>Whose name goes on the list?</h3>
              <small>Your tickets are sent here</small>
            </div>
            <label className="t11-field">
              <span>Full name</span>
              <input
                className="t11-input"
                name="name"
                value={draft.draft.name}
                onChange={(event) => draft.update({ name: event.target.value })}
                autoComplete="name"
                required
                aria-required="true"
                aria-invalid={!!errors.name}
                aria-describedby={desc("name")}
              />
              <FieldError id="t11-err-name" message={errors.name} />
            </label>
            <div className="t11-form-row">
              <label className="t11-field">
                <span>Email</span>
                <input
                  className="t11-input"
                  name="email"
                  type="email"
                  value={draft.draft.email}
                  onChange={(event) => draft.update({ email: event.target.value })}
                  autoComplete="email"
                  required
                  aria-required="true"
                  aria-invalid={!!errors.email}
                  aria-describedby={desc("email")}
                />
                <FieldError id="t11-err-email" message={errors.email} />
              </label>
              <label className="t11-field">
                <span>Phone</span>
                <input
                  className="t11-input"
                  name="phone"
                  type="tel"
                  value={draft.draft.phone}
                  onChange={(event) => draft.update({ phone: event.target.value })}
                  autoComplete="tel"
                  required
                  aria-required="true"
                  aria-invalid={!!errors.phone}
                  aria-describedby={desc("phone")}
                />
                <FieldError id="t11-err-phone" message={errors.phone} />
              </label>
            </div>
            {count > 1 ? (
              <label className="t11-field">
                <span>Names of your other guests (optional)</span>
                <textarea
                  className="t11-input"
                  name="notes"
                  rows={2}
                  maxLength={NOTES_MAX}
                  value={draft.draft.notes}
                  onChange={(event) => draft.update({ notes: event.target.value })}
                  placeholder="So the door team can find them on the list"
                  aria-invalid={!!errors.notes}
                  aria-describedby={desc("notes")}
                />
                <FieldError id="t11-err-notes" message={errors.notes} />
              </label>
            ) : null}

            {formError ? (
              <div className="t11-tk-error" role="alert">
                <p>{formError}</p>
                {Object.keys(problems).length ? (
                  <p>
                    <Link href={`${ticketsHref(baseUrl)}/cart`}>Review your tickets</Link>
                  </p>
                ) : null}
              </div>
            ) : null}

            {card ? (
              <button type="submit" className="t11-btn t11-btn-lg t11-btn-block" disabled={busy}>
                {redirecting ? "Taking you to Paystack" : busy ? "Please wait" : `Pay ${formatNaira(subtotal)}`}
                {!busy ? <IconArrow size={18} /> : null}
              </button>
            ) : null}
            <WhatsAppTicketButton
              rows={rows}
              label={card ? "Book on WhatsApp instead" : "Book on WhatsApp"}
              className={card ? undefined : "t11-btn t11-btn-lg t11-btn-block"}
              getDetails={formDetails}
            />
            <p className="t11-tk-fine t11-tk-center" role="status">
              {!card
                ? canWhatsApp
                  ? "Send your booking on WhatsApp. We confirm your tickets and how to pay in the chat."
                  : "Ticket sales are paused right now. Please call us to book."
                : redirecting
                  ? "Redirecting to Paystack to complete your payment."
                  : "You pay securely on Paystack's page. Your order reference is your ticket."}
            </p>
          </form>

          <aside className="t11-tk-summary" aria-label="Ticket summary">
            <h2 className="t11-tk-summary-title">Your tickets</h2>
            <BagLines rows={rows} serverProblems={problems} readOnly />
            <p className="t11-tk-sum">
              <span>Total</span>
              <b>{formatNaira(subtotal)}</b>
            </p>
            <Link className="t11-textlink t11-tk-center" href={`${ticketsHref(baseUrl)}/cart`}>
              Edit tickets
            </Link>
          </aside>
        </div>
      </div>
    </section>
  );
}

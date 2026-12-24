"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { startCheckout } from "@/lib/shop/checkoutClient";
import { useCheckoutDraft } from "@/lib/shop/useCheckoutDraft";
import {
  parseCheckoutBody,
  parseCustomerEmail,
  parseCustomerName,
  parseCustomerPhone,
} from "@/lib/shop/checkoutInput";
import { formatNaira } from "@/lib/shop/money";
import { cardCheckoutOpen, orderWhatsApp } from "@/lib/shop/checkoutMode";
import { shopHref, useGlass } from "../ctx";
import { IconArrow, IconBag, IconCheck, IconLock } from "../icons";
import { Slash } from "../parts/Img";
import { NOTES_TOTAL, orderNotes } from "../lib";
import CartLines, { type LineProblem } from "./CartLines";
import { useBag } from "./useBag";
import WhatsAppOrderButton from "./WhatsAppOrderButton";

type Field = "name" | "email" | "phone" | "address" | "notes";
type Errors = Partial<Record<Field, string>>;

const ADDRESS_MAX = 300;
// Free text may contain tabs/newlines but no other control characters (same rule as the server).
const TEXT_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <span id={id} className="gx-err" role="alert">
      {message}
    </span>
  ) : null;
}

/** Guest checkout: contact, delivery or pickup, then Paystack. Validation mirrors the server's rules. */
export default function CheckoutPage() {
  const { baseUrl, shop, cart, profile, design } = useGlass();
  const { rows, subtotal, blocked, ready, words } = useBag();
  const word = design.words.cart;
  // Engravings and gift cards go in the order's notes; the shopper has the rest of the field.
  const notesMax = NOTES_TOTAL - (words.length ? words.join("; ").length + 2 : 0);
  const formRef = useRef<HTMLFormElement>(null);

  const checkoutDraft = useCheckoutDraft(shop?.siteId);
  const { method } = checkoutDraft.draft;
  const setMethod = (value: "delivery" | "pickup") => checkoutDraft.update({ method: value });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<number, LineProblem>>({});
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  if (!shop) return null;
  // WhatsApp-only shops (checkout mode 'whatsapp') have no Paystack step: the form's details ride along in the chat.
  const card = cardCheckoutOpen(shop.settings.checkoutMode);
  const canWhatsApp = orderWhatsApp(shop.settings, profile.whatsapp) !== null;
  const pickup = shop.settings.pickupEnabled;
  const effective = pickup ? method : "delivery";
  const zones = shop.settings.deliveryZones ?? [];
  const zone = zones.find((option) => option.name === checkoutDraft.draft.area);
  const needsArea = effective === "delivery" && zones.length > 0 && !zone;
  const fee = effective === "pickup" ? 0 : zone?.feeKobo ?? (zones.length ? 0 : shop.settings.deliveryFeeKobo);
  const total = subtotal + fee;

  // Whatever the shopper has typed so far rides along in the WhatsApp message.
  const formDetails = () => {
    const data = formRef.current ? new FormData(formRef.current) : null;
    const get = (k: string) => String(data?.get(k) ?? "");
    return { name: get("name"), phone: get("phone"), email: get("email"), address: get("address"), notes: get("notes") };
  };

  const focusFirst = (errs: Errors) => {
    const order: Field[] = ["name", "email", "phone", "address", "notes"];
    const first = order.find((f) => errs[f]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || !card) return;
    if (needsArea) {
      formRef.current?.querySelector<HTMLSelectElement>('[name="deliveryArea"]')?.focus();
      return;
    }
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
    const address = get("address").trim();
    if (effective === "delivery") {
      if (!address) errs.address = "Enter your delivery address.";
      else if (address.length > ADDRESS_MAX || TEXT_CONTROL_RE.test(address)) {
        errs.address = `Delivery address must be at most ${ADDRESS_MAX} characters.`;
      }
    }
    const notes = get("notes").trim();
    if (notes.length > notesMax || TEXT_CONTROL_RE.test(notes)) errs.notes = `Notes must be at most ${notesMax} characters.`;
    setErrors(errs);
    if (Object.keys(errs).length) {
      focusFirst(errs);
      return;
    }
    if (blocked) {
      setFormError(`Some items in your ${word} are no longer available. Update it to continue.`);
      return;
    }

    const payload = {
      lines: cart.lines,
      customer: { name: get("name"), email: get("email"), phone: get("phone") },
      deliveryMethod: effective,
      ...(effective === "delivery" && zone ? { deliveryArea: zone.name, deliveryQuoteKobo: zone.feeKobo } : {}),
      address: effective === "delivery" ? address : null,
      notes: orderNotes(words, notes) || null,
    };
    const check = parseCheckoutBody(payload);
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setBusy(true);
    const res = await startCheckout(shop.siteId, payload);
    if (res.ok) {
      checkoutDraft.clear();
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

  if (!ready) {
    return (
      <section className="gx-co gx-shop">
        <div className="gx-container">
          <h1 className="gx-h1">Checkout</h1>
          <p role="status">
            Loading your {word}
          </p>
        </div>
      </section>
    );
  }

  if (rows.length === 0) {
    return (
      <section className="gx-co gx-shop">
        <div className="gx-container">
          <h1 className="gx-h1">Checkout</h1>
          <div className="gx-empty gx-glass">
            <span className="gx-empty-ico" aria-hidden="true">
              <IconBag size={30} />
            </span>
            <p className="gx-h3">Your {word} is empty</p>
            <Link className="gx-btn gx-btn-lg" href={shopHref(baseUrl)}>
              Continue shopping
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const desc = (f: Field) => (errors[f] ? `gx-err-${f}` : undefined);

  // Radio cards: arrows move between delivery and pickup.
  const onMethodKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowDown";
    const prev = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (!next && !prev) return;
    e.preventDefault();
    const to = effective === "delivery" ? "pickup" : "delivery";
    setMethod(to);
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-method="${to}"]`)?.focus();
  };

  const methodCard = (m: "delivery" | "pickup", name: string, sub: string, price: string) => {
    const checked = effective === m;
    return (
      <button
        key={m}
        type="button"
        role="radio"
        className="gx-opt"
        aria-checked={checked}
        data-method={m}
        tabIndex={checked ? 0 : -1}
        onClick={() => setMethod(m)}
        onKeyDown={onMethodKey}
      >
        <span>
          <span className="gx-opt-name">{name}</span>
          <span className="gx-opt-sub">{sub}</span>
        </span>
        <span className="gx-opt-price">{price}</span>
        <span className="gx-opt-check" aria-hidden="true">
          {checked ? <IconCheck size={13} /> : null}
        </span>
      </button>
    );
  };

  return (
    <section className="gx-co gx-shop">
      <div className="gx-container">
        <header className="gx-shophead gx-glass">
          <nav className="gx-crumbs" aria-label="Breadcrumb">
            <Link href={shopHref(baseUrl)}>Shop</Link>
            <Slash />
            <Link href={`${shopHref(baseUrl)}/cart`}>{word[0]!.toUpperCase() + word.slice(1)}</Link>
            <Slash />
            <span aria-current="page">Checkout</span>
          </nav>
          <h1 className="gx-h1">Checkout</h1>
        </header>

        <div className="gx-co-layout">
          <form id="gx-checkout-form" ref={formRef} className="gx-co-form" onSubmit={onSubmit} noValidate aria-label="Checkout">
            <fieldset className="gx-co-card gx-glass">
              <legend>Who is it for?</legend>
              <label className="gx-field">
                <span>Full name</span>
                <input
                  className="gx-input"
                  name="name"
                  value={checkoutDraft.draft.name}
                  onChange={(event) => checkoutDraft.update({ name: event.target.value })}
                  autoComplete="name"
                  required
                  aria-required="true"
                  aria-invalid={!!errors.name}
                  aria-describedby={desc("name")}
                />
                <FieldError id="gx-err-name" message={errors.name} />
              </label>
              <div className="gx-co-row">
                <label className="gx-field">
                  <span>Email</span>
                  <input
                    className="gx-input"
                    name="email"
                    value={checkoutDraft.draft.email}
                    onChange={(event) => checkoutDraft.update({ email: event.target.value })}
                    type="email"
                    autoComplete="email"
                    required
                    aria-required="true"
                    aria-invalid={!!errors.email}
                    aria-describedby={desc("email")}
                  />
                  <FieldError id="gx-err-email" message={errors.email} />
                </label>
                <label className="gx-field">
                  <span>Phone</span>
                  <input
                    className="gx-input"
                    name="phone"
                    value={checkoutDraft.draft.phone}
                    onChange={(event) => checkoutDraft.update({ phone: event.target.value })}
                    type="tel"
                    autoComplete="tel"
                    required
                    aria-required="true"
                    aria-invalid={!!errors.phone}
                    aria-describedby={desc("phone")}
                  />
                  <FieldError id="gx-err-phone" message={errors.phone} />
                </label>
              </div>
            </fieldset>

            <fieldset className="gx-co-card gx-glass">
              <legend>{pickup ? "Delivery or pickup" : "Where is it going?"}</legend>
              {pickup ? (
                <div className="gx-co-opts" role="radiogroup" aria-label="Delivery method">
                  {methodCard("delivery", "Delivery", "To your address", zones.length ? "By area" : shop.settings.deliveryFeeKobo > 0 ? formatNaira(shop.settings.deliveryFeeKobo) : "Free")}
                  {methodCard("pickup", "Pickup", "Collect your order", "Free")}
                </div>
              ) : null}
              {effective === "delivery" && zones.length > 0 ? (
                <label className="gx-field">
                  <span>Delivery area</span>
                  <select name="deliveryArea" className="gx-input" required value={zone?.name ?? ""}
                    onChange={(event) => checkoutDraft.update({ area: event.target.value })}>
                    <option value="">Choose your area</option>
                    {zones.map((option) => <option key={option.name} value={option.name}>{option.name} · {option.feeKobo ? formatNaira(option.feeKobo) : "Free"}</option>)}
                  </select>
                  <small>Delivery is available to the areas listed.</small>
                </label>
              ) : null}
              {effective === "delivery" ? (
                <label className="gx-field">
                  <span>Delivery address</span>
                  <textarea
                    className="gx-input"
                    name="address"
                    value={checkoutDraft.draft.address}
                    onChange={(event) => checkoutDraft.update({ address: event.target.value })}
                    rows={3}
                    maxLength={ADDRESS_MAX}
                    autoComplete="street-address"
                    required
                    aria-required="true"
                    aria-invalid={!!errors.address}
                    aria-describedby={desc("address")}
                  />
                  <FieldError id="gx-err-address" message={errors.address} />
                </label>
              ) : shop.settings.pickupNote ? (
                <p className="gx-co-note">{shop.settings.pickupNote}</p>
              ) : null}
              <label className="gx-field">
                <span>Notes (optional)</span>
                <textarea
                  className="gx-input"
                  name="notes"
                  value={checkoutDraft.draft.notes}
                  onChange={(event) => checkoutDraft.update({ notes: event.target.value })}
                  rows={2}
                  maxLength={notesMax}
                  aria-invalid={!!errors.notes}
                  aria-describedby={desc("notes")}
                />
                <FieldError id="gx-err-notes" message={errors.notes} />
              </label>
            </fieldset>

            <div className="gx-co-card gx-glass" role="group" aria-labelledby="gx-co-pay-h">
              <p id="gx-co-pay-h" className="gx-co-legend">
                Payment
              </p>
              <p className="gx-co-note" role="status">
                {!card
                  ? canWhatsApp
                    ? "Send your order on WhatsApp. The shop confirms it and how to pay in the chat."
                    : "Online ordering is paused right now. Please contact the shop to order."
                  : redirecting
                    ? "Redirecting to Paystack to complete your payment."
                    : "You will pay securely on Paystack's page."}
              </p>
            </div>
          </form>

          <aside className="gx-co-card gx-glass gx-co-sum" aria-label="Order summary">
            <h2 className="gx-co-legend">Your order</h2>
            <CartLines rows={rows} serverProblems={problems} readOnly />
            <p className="gx-sum gx-sum-sm">
              <span>Subtotal</span>
              <span>{formatNaira(subtotal)}</span>
            </p>
            <p className="gx-sum gx-sum-sm">
              <span>{effective === "pickup" ? "Pickup" : "Delivery"}</span>
              <span>{needsArea ? "Choose your area" : fee > 0 ? formatNaira(fee) : "Free"}</span>
            </p>
            <p className="gx-sum gx-sum-lg">
              <span>Total</span>
              <b>{formatNaira(total)}</b>
            </p>

            {formError ? (
              <div className="gx-err" role="alert">
                <p>{formError}</p>
                {Object.keys(problems).length ? (
                  <p>
                    <Link href={`${shopHref(baseUrl)}/cart`}>Review your {word}</Link>
                  </p>
                ) : null}
              </div>
            ) : null}

            {card ? (
              <>
                <button type="submit" form="gx-checkout-form" className="gx-btn gx-btn-lg gx-btn-block" disabled={busy}>
                  {redirecting ? "Taking you to Paystack" : busy ? "Please wait" : "Pay with Paystack"}
                  {!busy ? <IconArrow size={18} /> : null}
                </button>
                <p className="gx-co-secure">
                  <IconLock size={13} /> Secured by Paystack
                </p>
              </>
            ) : null}
            <WhatsAppOrderButton
              rows={rows}
              label={card ? "Finish on WhatsApp instead" : "Send order on WhatsApp"}
              className={card ? undefined : "gx-btn gx-btn-lg gx-btn-block"}
              deliveryMethod={effective}
              deliveryArea={effective === "delivery" ? zone?.name : undefined}
              deliveryKobo={fee}
              getDetails={formDetails}
            />
            <Link className="gx-co-edit" href={`${shopHref(baseUrl)}/cart`}>
              Change your {word}
            </Link>
          </aside>
        </div>
      </div>
    </section>
  );
}

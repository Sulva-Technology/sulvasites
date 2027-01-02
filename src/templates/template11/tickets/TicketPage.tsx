"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct, ShopVariant } from "@/lib/shop/types";
import {
  findVariant,
  optionAvailable,
  optionGroups,
  productSoldOut,
  stockOf,
  unitPrice,
  variantInStock,
  variantLabelOf,
} from "@/templates/template7/shop/helpers";
import { ticketsHref, useT11 } from "../ctx";
import { Barcode, Confetti, IconAlert, IconCalendar, IconCheck, IconClock, IconMinus, IconPin, IconPlus, IconSparkle, IconTicket, Mesh } from "../icons";
import { eventInfo, eventPassed } from "./eventInfo";
import TicketCard from "./TicketCard";

const FACT_ICONS: Record<string, typeof IconCalendar> = {
  Date: IconCalendar,
  Time: IconClock,
  Doors: IconClock,
  Venue: IconPin,
};

function Body({ text }: { text: string }) {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!paras.length) return null;
  return (
    <div className="t11-tk-body">
      {paras.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

/** A ticket tier row: name, price, availability, picked with a radio. */
function TierRow({
  product,
  variant,
  checked,
  onPick,
}: {
  product: ShopProduct;
  variant: ShopVariant;
  checked: boolean;
  onPick: () => void;
}) {
  const s = stockOf(variant);
  const out = !variantInStock(variant);
  return (
    <label className="t11-tk-tier" data-checked={checked} data-out={out}>
      <input type="radio" name="tier" checked={checked} disabled={out} onChange={onPick} />
      <span className="t11-tk-tier-name">
        <b>{variantLabelOf(variant)}</b>
        <small>{out ? "Sold out" : s.kind === "low" ? `Only ${s.left} left` : "Available"}</small>
      </span>
      <span className="t11-tk-tier-price">{unitPrice(product, variant) === 0 ? "Free" : formatNaira(unitPrice(product, variant))}</span>
    </label>
  );
}

/** One event: poster, facts (date, time, venue...), ticket tiers, how many, and add to bag. */
export default function TicketPage({ product }: { product: ShopProduct }) {
  const { baseUrl, shop, cart, openCart, announce } = useT11();
  const info = useMemo(() => eventInfo(product.description), [product.description]);
  const passed = eventPassed(info);
  const groups = useMemo(() => optionGroups(product), [product]);
  const tiers = useMemo(() => [...product.variants].sort((a, b) => a.position - b.position), [product.variants]);
  // One option (e.g. "Ticket": Regular / VIP) shows as tier rows; anything richer falls back to selects.
  const tierRows = groups.length === 1;
  const [selected, setSelected] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const g of groups) {
      const firstOpen = g.values.find((v) => optionAvailable(product, {}, g.name, v));
      if (g.values.length === 1 || (tierRows && firstOpen)) init[g.name] = firstOpen ?? g.values[0];
    }
    return init;
  });
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const variant = findVariant(product, selected);
  const hasVariants = product.variants.length > 0;
  const soldOutAll = productSoldOut(product);
  const closed = passed || soldOutAll;
  const price = unitPrice(product, variant);
  const inBag = cart.lines
    .filter((l) => l.productId === product.id && l.variantId === (variant?.id ?? null))
    .reduce((n, l) => n + l.quantity, 0);
  const maxQty = variant && variant.stock !== null ? Math.max(0, variant.stock - inBag) : 20;
  const photo = product.images[0];

  const more = useMemo(() => (shop ? shop.products.filter((p) => p.id !== product.id).slice(0, 3) : []), [shop, product]);

  const pick = (name: string, value: string) => {
    setSelected((s) => ({ ...s, [name]: value }));
    setError(null);
    setQty(1);
  };

  const add = () => {
    if (closed) return;
    const missing = groups.find((g) => !selected[g.name]);
    if (missing) {
      setError(`Choose your ${missing.name.toLowerCase()} first.`);
      boxRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>("input:not(:disabled), select")?.focus();
      return;
    }
    if (hasVariants && (!variant || !variantInStock(variant))) {
      setError("That ticket is sold out. Choose another.");
      return;
    }
    const n = Math.min(qty, maxQty);
    if (n < 1) {
      setError("All the remaining tickets of this type are already in your bag.");
      return;
    }
    cart.add({ productId: product.id, variantId: variant?.id ?? null, quantity: n });
    announce(`${n} ${product.name} ${n === 1 ? "ticket" : "tickets"} added`);
    setError(null);
    setQty(1);
    openCart();
  };

  return (
    <>
      <section className="t11-hero t11-hero-page t11-tk-event" data-photo={!!photo}>
        <Mesh />
        <Confetti set="band" />
        <div className="t11-container t11-tk-event-grid">
          <div className="t11-tk-event-text">
            <nav className="t11-crumbs" aria-label="Breadcrumb">
              <Link href={`${baseUrl}/`}>Home</Link>
              <span aria-hidden="true">✦</span>
              <Link href={ticketsHref(baseUrl)}>Tickets</Link>
              <span aria-hidden="true">✦</span>
              <span aria-current="page">{product.name}</span>
            </nav>
            {info.shortDate ? <span className="t11-kicker">{info.shortDate}</span> : null}
            <h1 className="t11-h1">{product.name}</h1>
            {info.facts.length ? (
              <dl className="t11-tk-factlist">
                {info.facts.map((f) => {
                  const Icon = FACT_ICONS[f.label] ?? IconSparkle;
                  return (
                    <div key={f.label}>
                      <dt>
                        <Icon size={16} /> {f.label}
                      </dt>
                      <dd>{f.value}</dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}
            <Body text={info.body} />
          </div>

          <div className="t11-tk-box" ref={boxRef}>
            {photo ? (
              <figure className="t11-tk-poster">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.url} alt={photo.alt || product.name} loading="eager" fetchPriority="high" />
              </figure>
            ) : null}
            <div className="t11-tk-buy">
              <p className="t11-tk-buy-title">
                <IconTicket size={18} /> Tickets
              </p>

              {passed ? (
                <p className="t11-tk-closed" role="status">
                  This event has ended, so tickets are no longer on sale.
                </p>
              ) : soldOutAll ? (
                <p className="t11-tk-closed" role="status">
                  Sold out. Every ticket for this event has gone.
                </p>
              ) : tierRows ? (
                <fieldset className="t11-tk-tiers">
                  <legend className="t11-sr">Choose your {groups[0].name.toLowerCase()}</legend>
                  {tiers.map((v) => (
                    <TierRow
                      key={v.id}
                      product={product}
                      variant={v}
                      checked={variant?.id === v.id}
                      onPick={() => pick(groups[0].name, v.options[groups[0].name])}
                    />
                  ))}
                </fieldset>
              ) : groups.length > 1 ? (
                groups.map((g) => (
                  <label key={g.name} className="t11-field">
                    <span>{g.name}</span>
                    <select className="t11-input" value={selected[g.name] ?? ""} onChange={(e) => pick(g.name, e.target.value)}>
                      <option value="">Choose {g.name.toLowerCase()}</option>
                      {g.values.map((val) => {
                        const ok = optionAvailable(product, selected, g.name, val);
                        return (
                          <option key={val} value={val} disabled={!ok}>
                            {val}
                            {!ok ? " (sold out)" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                ))
              ) : (
                <p className="t11-tk-single">
                  <span>General admission</span>
                  <b>{price === 0 ? "Free" : formatNaira(price)}</b>
                </p>
              )}

              {!closed ? (
                <>
                  <div className="t11-tk-qty">
                    <span id="t11-tk-qty-label">How many?</span>
                    <div className="t11-tk-stepper t11-tk-stepper-lg" role="group" aria-labelledby="t11-tk-qty-label">
                      <button type="button" aria-label="One fewer ticket" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}>
                        <IconMinus size={16} />
                      </button>
                      <span aria-live="polite" aria-atomic="true">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label="One more ticket"
                        onClick={() => setQty((q) => Math.min(Math.max(1, maxQty), q + 1))}
                        disabled={qty >= maxQty}
                      >
                        <IconPlus size={16} />
                      </button>
                    </div>
                  </div>
                  <p className="t11-tk-sum" aria-live="polite">
                    <span>Total</span>
                    <b>{price * qty === 0 ? "Free" : formatNaira(price * qty)}</b>
                  </p>
                  <button type="button" className="t11-btn t11-btn-lg t11-btn-block" onClick={add}>
                    Add {qty} {qty === 1 ? "ticket" : "tickets"}
                  </button>
                  {error ? (
                    <p className="t11-tk-error" role="alert">
                      <IconAlert size={16} /> {error}
                    </p>
                  ) : (
                    <p className="t11-tk-fine">
                      <IconCheck size={15} /> Pay securely online. Show your order reference at the door.
                    </p>
                  )}
                </>
              ) : null}
              <Barcode className="t11-tk-buy-code" />
            </div>
          </div>
        </div>
      </section>

      {more.length > 0 ? (
        <section className="t11-section t11-tk-more" aria-labelledby="t11-tk-more-h">
          <div className="t11-container">
            <header className="t11-head t11-head-center">
              <span className="t11-kicker">More events</span>
              <h2 id="t11-tk-more-h" className="t11-h2">
                Also on <span className="t11-hl">sale</span>
              </h2>
            </header>
            <div className="t11-packages t11-tk-grid" data-count={more.length}>
              {more.map((p, i) => (
                <TicketCard key={p.id} product={p} index={i + 1} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

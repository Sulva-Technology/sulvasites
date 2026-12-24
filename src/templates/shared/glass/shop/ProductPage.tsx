"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { orderWhatsApp } from "@/lib/shop/checkoutMode";
import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct } from "@/lib/shop/types";
import { buildWhatsAppOrderLink, buildWhatsAppProductMessage } from "@/lib/shop/whatsappOrder";
import { buildWhatsAppLink } from "@/templates/shared/links";
import { shopHref, useGlass } from "../ctx";
import { pane } from "../design";
import { IconChat, IconChevron } from "../icons";
import { describe, detailFacts, scentNotes, swatchOf, widthCm } from "../lib";
import Img, { Slash } from "../parts/Img";
import FitCheck from "./FitCheck";
import { categoryName, findVariant, isOnSale, optionAvailable, optionGroups, priceRange, productSoldOut, stockOf, unitPrice, variantInStock, type OptionGroup } from "./helpers";
import { ProductGrid } from "./ProductCard";
import Stepper from "./Stepper";
import { keptWords, keptWrap, useAddToCart, wordFields, type WordField } from "./useAddToCart";

/**
 * A product: its photos sharp on one side, and one sheet of glass with everything needed to buy it.
 * "Label: value" lines of the description become scent notes, spec tiles, the wall check, engraving and
 * the gift card, so each kind of shop gets its own page without the owner filling extra forms.
 */
export default function ProductPage({ product }: { product: ShopProduct }) {
  const { baseUrl, shop, cart, openCart, profile, design } = useGlass();
  const groups = useMemo(() => optionGroups(product), [product]);
  const about = useMemo(() => describe(product.description), [product]);
  const fields = useMemo(() => wordFields(about.facts), [about]);
  const [picked, setPicked] = useState<Record<string, string>>(() => Object.fromEntries(
      groups.flatMap((g) => {
        const only = g.values.length === 1 ? g.values[0]! : null;
        const kept = /wrap/i.test(g.name) ? g.values.find((v) => v === keptWrap()) : null;
        return only || kept ? [[g.name, (only ?? kept)!]] : [];
      }),
    ));
  const [words, setWords] = useState<Partial<Record<WordField["label"], string>>>(() => Object.fromEntries(fields.map((w) => [w.label, keptWords(w.label, w.max)])));
  const [qty, setQty] = useState(1);
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<number | null>(null);
  const addToCart = useAddToCart();

  const word = design.words.cart;
  const variant = findVariant(product, picked);
  const hasVariants = product.variants.length > 0;
  const soldOut = productSoldOut(product);
  const stock = variant ? stockOf(variant) : null;
  const price = unitPrice(product, variant);
  const range = priceRange(product);
  const from = !variant && range.min !== range.max;
  const inCart = cart.lines.filter((l) => l.productId === product.id && l.variantId === (variant?.id ?? null)).reduce((n, l) => n + l.quantity, 0);
  const maxQty = variant && variant.stock !== null ? Math.max(1, variant.stock - inCart) : 99;
  const category = shop?.categories.find((c) => c.id === product.categoryId) ?? null;
  const images = product.images;
  const shown = images[Math.min(at, images.length - 1)];
  const notes = scentNotes(about.facts);
  const details = detailFacts(about.facts);
  const width = widthCm(product);
  const settings = shop?.settings;
  const wa = orderWhatsApp(settings, profile.whatsapp);
  const zoned = Boolean(settings?.deliveryZones?.length);
  const fee = settings?.deliveryFeeKobo ?? 0;

  const related = useMemo(() => {
    if (!shop) return [];
    const others = shop.products.filter((p) => p.id !== product.id);
    const same = others.filter((p) => p.categoryId && p.categoryId === product.categoryId);
    return [...same, ...others.filter((p) => !same.includes(p))].slice(0, 4);
  }, [shop, product]);

  const pick = (name: string, value: string) => {
    setPicked((s) => ({ ...s, [name]: value }));
    setError(null);
    setQty(1);
  };
  const go = (dir: 1 | -1) => images.length > 1 && setAt((Math.min(at, images.length - 1) + dir + images.length) % images.length);

  const add = () => {
    if (soldOut) return;
    const missing = groups.find((g) => !picked[g.name]);
    if (missing) {
      setError(`Choose ${/^[aeiou]/i.test(missing.name) ? "an" : "a"} ${missing.name.toLowerCase()} first.`);
      const group = [...(formRef.current?.querySelectorAll<HTMLElement>("[data-group]") ?? [])].find((el) => el.dataset.group === missing.name);
      group?.querySelector<HTMLElement>('[role="radio"]:not([aria-disabled="true"])')?.focus();
      return;
    }
    if (hasVariants && (!variant || !variantInStock(variant))) {
      setError("That combination is sold out. Try another.");
      return;
    }
    const stopped = addToCart(product, variant, qty, words);
    setError(stopped);
    if (stopped) return;
    setQty(1);
    openCart();
  };

  // Arrow keys move between the choices that can still be bought, as radio buttons do.
  const onKey = (e: ReactKeyboardEvent<HTMLElement>, g: OptionGroup) => {
    const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
    if (!forward && e.key !== "ArrowLeft" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const can = g.values.filter((v) => optionAvailable(product, picked, g.name, v));
    if (!can.length) return;
    const i = can.indexOf(picked[g.name] ?? "");
    const next = can[(forward ? i + 1 : i <= 0 ? can.length - 1 : i - 1) % can.length]!;
    pick(g.name, next);
    const radios = e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]');
    [...(radios ?? [])].find((el) => el.dataset.value === next)?.focus();
  };

  return (
    <section className="gx-shop gx-pdp">
      <div className="gx-container">
        <div className="gx-pdp-grid">
          <div
            className="gx-stage"
            onPointerDown={(e) => (swipe.current = e.clientX)}
            onPointerUp={(e) => {
              const dx = swipe.current === null ? 0 : e.clientX - swipe.current;
              swipe.current = null;
              if (Math.abs(dx) >= 40) go(dx < 0 ? 1 : -1);
            }}
            onPointerCancel={() => (swipe.current = null)}
          >
            {shown ? <Img key={shown.url} src={shown.url} alt={shown.alt || product.name} eager /> : <span aria-hidden="true">{product.name.slice(0, 1)}</span>}
            {images.length > 1 ? (
              <div className="gx-stage-nav gx-glass">
                <button type="button" className="gx-icon gx-prev" aria-label="Previous photo" onClick={() => go(-1)}>
                  <IconChevron size={18} />
                </button>
                {images.length <= 6 ? (
                  images.map((im, i) => (
                    <button key={im.url + i} type="button" className="gx-thumb" aria-label={`Photo ${i + 1} of ${images.length}`} aria-pressed={i === at} onClick={() => setAt(i)}>
                      <Img src={im.url} />
                    </button>
                  ))
                ) : (
                  <span>
                    {at + 1} of {images.length}
                  </span>
                )}
                <button type="button" className="gx-icon" aria-label="Next photo" onClick={() => go(1)}>
                  <IconChevron size={18} />
                </button>
              </div>
            ) : null}
          </div>

          <div className={`gx-buy ${pane(design, "buy")}`} ref={formRef}>
            <nav className="gx-crumbs" aria-label="Breadcrumb">
              <Link href={shopHref(baseUrl)}>Shop</Link>
              {category && shop ? (
                <>
                  <Slash />
                  <Link href={`${baseUrl}/shop/c/${category.slug}`}>{categoryName(shop, product)}</Link>
                </>
              ) : null}
            </nav>
            <header>
              <h1 className="gx-pdp-name">{product.name}</h1>
              {about.lead ? <p>{about.lead}</p> : null}
              <p className="gx-pdp-price">
                {from ? "From " : null}
                {formatNaira(from ? range.min : price)}
                {isOnSale(product) && !from && price === product.priceKobo ? (
                  <s>
                    <span className="gx-sr">Was </span>
                    {formatNaira(product.compareAtKobo ?? 0)}
                  </s>
                ) : null}
              </p>
            </header>

            {groups.map((g) => {
              const swatches = /colou?r|wrap|finish|metal|legs|fabric/i.test(g.name) && g.values.every((v) => swatchOf(v));
              const firstOpen = g.values.find((v) => optionAvailable(product, picked, g.name, v));
              return (
                <div key={g.name} className="gx-opt-group">
                  <p>
                    <b>{g.name}</b> {swatches ? picked[g.name] : null}
                  </p>
                  <div className={swatches ? "gx-swatches" : "gx-choices"} role="radiogroup" aria-label={g.name} data-group={g.name}>
                    {g.values.map((val) => {
                      const ok = optionAvailable(product, picked, g.name, val);
                      const checked = picked[g.name] === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          aria-disabled={!ok}
                          data-value={val}
                          tabIndex={checked || (!picked[g.name] && val === firstOpen) ? 0 : -1}
                          onClick={() => ok && pick(g.name, val)}
                          onKeyDown={(e) => onKey(e, g)}
                        >
                          {swatches ? <i style={{ background: swatchOf(val)! }} aria-hidden="true" /> : null}
                          {val}
                          {ok ? null : <span className="gx-sr"> (sold out)</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {notes.length ? (
              <dl className="gx-notes" aria-label="How it wears through the day">
                {notes.map((n) => (
                  <div key={n.label}>
                    <dt>{n.label}</dt>
                    <dd>{n.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {details.length ? (
              <dl className="gx-specs">
                {details.map((d) => (
                  <div key={d.label}>
                    <dt>{d.label}</dt>
                    <dd>{d.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {fields.map((w) => (
              <label key={w.label} className="gx-field">
                <span>
                  {w.label === "engraving" ? `Engraving, up to ${w.max} letters` : "Your card"} <small>(optional)</small>
                </span>
                {w.label === "engraving" ? (
                  <input className="gx-input gx-input-words" maxLength={w.max} value={words.engraving ?? ""} onChange={(e) => setWords((s) => ({ ...s, engraving: e.target.value }))} />
                ) : (
                  <textarea className="gx-input" rows={3} maxLength={w.max} value={words.card ?? ""} onChange={(e) => setWords((s) => ({ ...s, card: e.target.value }))} />
                )}
              </label>
            ))}

            <div className="gx-buy-row">
              <Stepper label="Quantity" value={qty} onLess={() => setQty((n) => Math.max(1, n - 1))} onMore={() => setQty((n) => Math.min(maxQty, n + 1))} lessDisabled={qty <= 1} moreDisabled={qty >= maxQty} />
              <p aria-live="polite">{soldOut || stock?.kind === "out" ? "Sold out" : stock?.kind === "low" ? `Only ${stock.left} left` : "In stock"}</p>
            </div>
            {error ? (
              <p className="gx-err" role="alert">
                {error}
              </p>
            ) : null}
            <div className="gx-buy-acts">
              <button type="button" className="gx-btn gx-btn-lg gx-btn-pop" onClick={add} aria-disabled={soldOut}>
                {soldOut ? "Sold out" : from ? `Add to ${word}` : `Add to ${word}, ${formatNaira(price * qty)}`}
              </button>
              {wa ? (
                <a
                  className="gx-btn gx-btn-lg gx-btn-line"
                  href={buildWhatsAppLink(wa)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    const options = { ...picked, ...(words.engraving?.trim() ? { Engraving: words.engraving.trim() } : {}), ...(words.card?.trim() ? { Card: words.card.trim() } : {}) };
                    const href = buildWhatsAppOrderLink(
                      wa,
                      buildWhatsAppProductMessage({
                        businessName: profile.business_name, productName: product.name, options, quantity: qty, unitKobo: price,
                        url: `${window.location.origin}${window.location.pathname}`,
                      }),
                    );
                    if (href) e.currentTarget.href = href;
                  }}
                >
                  <IconChat size={18} /> WhatsApp
                </a>
              ) : null}
            </div>
            <p className="gx-small">
              {zoned ? "Delivery is priced by area at checkout." : fee > 0 ? `Delivery is ${formatNaira(fee)}, added at checkout.` : "Delivery is free."}
              {settings?.pickupEnabled ? ` ${settings.pickupNote || "You can also pick it up."}` : ""}
            </p>
          </div>
        </div>

        {width ? (
          <div className="gx-pad gx-glass">
            <FitCheck name={product.name} width={width}>
              <h2 className="gx-h2">Will it fit?</h2>
            </FitCheck>
          </div>
        ) : null}
        {about.body.join(" ").length > about.lead.length + 2 ? (
          <article className="gx-prose gx-glass" data-titled>
            <h2 className="gx-h2">About it</h2>
            <div className="gx-prose-body">
              {about.body.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </article>
        ) : null}
        {related.length ? (
          <div className="gx-related">
            <h2 className="gx-h2">More from the shop</h2>
            <ProductGrid products={related} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

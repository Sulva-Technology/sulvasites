"use client";

import Link from "next/link";

import { formatNaira } from "@/lib/shop/money";
import type { ShopProduct } from "@/lib/shop/types";
import { priceRange, productHref, productSoldOut } from "@/templates/template7/shop/helpers";
import { useT11 } from "../ctx";
import { Barcode, IconArrow, IconCalendar, IconPin } from "../icons";
import { eventInfo, eventPassed } from "./eventInfo";

const TONES = ["violet", "peach", "plum"] as const;

export function FromPrice({ product }: { product: ShopProduct }) {
  const { min, max } = priceRange(product);
  return (
    <span className="t11-tk-price">
      {min !== max ? <small>From </small> : null}
      {min === 0 ? "Free" : formatNaira(min)}
    </span>
  );
}

/** An event on sale as a ticket stub: date chip, name, venue, tear line, price and "Get tickets". */
export default function TicketCard({ product, index }: { product: ShopProduct; index: number }) {
  const { baseUrl } = useT11();
  const info = eventInfo(product.description);
  const passed = eventPassed(info);
  const sold = productSoldOut(product);
  const href = productHref(baseUrl, product);
  const photo = product.images[0];
  const state = passed ? "Event ended" : sold ? "Sold out" : null;

  return (
    <article className="t11-pass t11-tk-card t11-reveal" data-tone={TONES[index % TONES.length]} data-off={!!state}>
      {photo ? (
        <Link href={href} className="t11-tk-photo" tabIndex={-1} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.url} alt="" loading={index < 3 ? "eager" : "lazy"} />
        </Link>
      ) : null}
      <div className="t11-pass-main">
        <div className="t11-pass-top">
          <span className="t11-pass-no">{state ?? info.shortDate ?? "On sale"}</span>
        </div>
        <h3 className="t11-pass-title">
          <Link href={href} className="t11-tk-link">
            {product.name}
          </Link>
        </h3>
        <ul className="t11-tk-facts">
          {info.facts
            .filter((f) => f.label === "Date" || f.label === "Venue")
            .map((f) => (
              <li key={f.label}>
                {f.label === "Date" ? <IconCalendar size={15} /> : <IconPin size={15} />}
                <span>
                  <span className="t11-sr">{f.label}: </span>
                  {f.value}
                </span>
              </li>
            ))}
        </ul>
      </div>
      <div className="t11-pass-tear" aria-hidden="true" />
      <div className="t11-pass-stub">
        <FromPrice product={product} />
        {state ? (
          <Barcode className="t11-pass-code" />
        ) : (
          <Link className="t11-pass-link" href={href} aria-label={`Get tickets for ${product.name}`}>
            Get tickets <IconArrow size={16} />
          </Link>
        )}
      </div>
    </article>
  );
}

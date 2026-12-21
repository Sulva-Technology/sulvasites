"use client";

import { useRef, useState, type MouseEvent } from "react";

import {
  buildWhatsAppOrderLink,
  buildWhatsAppOrderMessage,
  type WhatsAppOrderDetails,
  type WhatsAppOrderInput,
} from "@/lib/shop/whatsappOrder";
import { registerWhatsAppOrder } from "@/lib/shop/whatsappOrderClient";
import { orderWhatsApp } from "@/lib/shop/checkoutMode";
import { productHref, type ResolvedLine } from "@/templates/template7/shop/helpers";
import { useT11 } from "../ctx";
import { IconChat } from "../icons";

type Props = {
  rows: ResolvedLine[];
  className?: string;
  label?: string;
  /** Read at click time (what the buyer has typed into checkout so far). */
  getDetails?: () => WhatsAppOrderDetails;
};

/**
 * Sends the tickets to the organiser on WhatsApp, pre-typed. The bag is first recorded as a pending
 * WhatsApp order (its reference goes in the message) so the organiser finds it under Orders. Tickets
 * are always collected at the door, so no delivery choice is involved. Hidden when the checkout mode
 * is card-only or no WhatsApp number is set.
 */
export default function WhatsAppTicketButton({
  rows,
  className = "t11-btn t11-btn-ghost t11-btn-block",
  label = "Book on WhatsApp instead",
  getDetails,
}: Props) {
  const { profile, baseUrl, siteId, shop } = useT11();
  const whatsapp = orderWhatsApp(shop?.settings, profile.whatsapp);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const orderable = rows.filter((r) => r.product && r.problem === null);

  const urlOf = (origin: string | null, productId: string) => {
    const p = orderable.find((r) => r.product!.id === productId)?.product;
    return origin && p ? `${origin}${productHref(baseUrl, p)}` : null;
  };

  const localMessage = (origin: string | null, details?: WhatsAppOrderDetails): WhatsAppOrderInput => ({
    businessName: profile.business_name,
    items: orderable.map((r) => ({
      name: r.product!.name,
      variantLabel: r.variant ? Object.values(r.variant.options).join(" / ") : null,
      quantity: r.line.quantity,
      unitKobo: r.unitKobo,
      lineTotalKobo: r.totalKobo,
      url: urlOf(origin, r.product!.id),
    })),
    subtotalKobo: orderable.reduce((n, r) => n + r.totalKobo, 0),
    deliveryMethod: "pickup",
    deliveryKobo: 0,
    customer: details ?? null,
    tickets: true,
  });

  const href = buildWhatsAppOrderLink(whatsapp, buildWhatsAppOrderMessage(localMessage(null)));
  if (!href || orderable.length === 0) return null;

  const onClick = async (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (busy.current) return;
    const details = getDetails?.();
    busy.current = true;
    setPending(true);
    // Open the tab inside the click so popup blockers allow it; it's pointed at WhatsApp below.
    const win = window.open("", "_blank");
    if (win) win.opener = null;

    const origin = window.location.origin;
    const order = await registerWhatsAppOrder(siteId, {
      lines: orderable.map((r) => r.line),
      deliveryMethod: "pickup",
      customer: details ? { name: details.name ?? "", email: details.email ?? "", phone: details.phone ?? "" } : undefined,
      address: null,
      notes: details?.notes ?? null,
    });
    const message: WhatsAppOrderInput = order
      ? {
          businessName: profile.business_name,
          reference: order.reference,
          items: order.items.map((i) => ({ ...i, url: urlOf(origin, i.productId) })),
          subtotalKobo: order.subtotalKobo,
          deliveryMethod: "pickup",
          deliveryKobo: 0,
          customer: details ?? null,
          tickets: true,
        }
      : localMessage(origin, details);
    const link = buildWhatsAppOrderLink(whatsapp, buildWhatsAppOrderMessage(message)) ?? href;

    if (win && !win.closed) win.location.href = link;
    else window.location.href = link;
    busy.current = false;
    setPending(false);
  };

  return (
    <a className={className} href={href} target="_blank" rel="noreferrer" onClick={onClick} aria-busy={pending}>
      <IconChat size={18} /> {pending ? "Opening WhatsApp…" : label}
    </a>
  );
}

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
import { useGlass } from "../ctx";
import { IconChat } from "../icons";
import { orderNotes } from "../lib";
import { productHref, type ResolvedLine } from "./helpers";
import { useBag } from "./useBag";

type Props = {
  rows: ResolvedLine[];
  className?: string;
  label?: string;
  deliveryMethod?: "delivery" | "pickup";
  deliveryArea?: string;
  deliveryKobo?: number;
  /** Read at click time (e.g. what the shopper has typed into checkout so far). */
  getDetails?: () => WhatsAppOrderDetails;
  onNavigate?: () => void;
};

/**
 * Sends the cart to the business on WhatsApp, pre-typed, for shoppers who'd rather finish the order in chat.
 * The cart is first recorded as a pending WhatsApp order (its reference goes in the message) so the owner
 * can find it under Orders and mark it completed. If that fails, WhatsApp still opens without a reference.
 * Hidden when the shop's checkout mode is card-only or no WhatsApp number is set.
 */
export default function WhatsAppOrderButton({
  rows,
  className = "gx-btn gx-btn-line gx-btn-block gx-wa",
  label = "Order on WhatsApp",
  deliveryMethod,
  deliveryArea,
  deliveryKobo,
  getDetails,
  onNavigate,
}: Props) {
  const { profile, baseUrl, siteId, shop } = useGlass();
  const whatsapp = orderWhatsApp(shop?.settings, profile.whatsapp);
  const { words } = useBag();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const zoned = (shop?.settings.deliveryZones?.length ?? 0) > 0;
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
    deliveryMethod: deliveryMethod ?? null,
    deliveryKobo: deliveryKobo ?? null,
    customer: details ?? null,
  });

  const href = buildWhatsAppOrderLink(whatsapp, buildWhatsAppOrderMessage(localMessage(null)));
  if (!href || orderable.length === 0 || (zoned && !deliveryMethod)) return null;

  const onClick = async (e: MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    e.preventDefault();
    if (busy.current) return;
    const typed = getDetails?.();
    // Engravings and gift card messages travel in the order's notes.
    const details = typed || words.length ? { ...typed, notes: orderNotes(words, typed?.notes ?? "") } : undefined;
    setError(null);
    if (zoned && deliveryMethod === "delivery" && (!deliveryArea || !details?.address?.trim())) {
      setError("Choose your delivery area and enter your address.");
      return;
    }
    busy.current = true;
    setPending(true);
    // Open the tab now, inside the click, so popup blockers allow it; it's pointed at WhatsApp below.
    const win = window.open("", "_blank");
    if (win) win.opener = null;

    const origin = window.location.origin;
    const order = await registerWhatsAppOrder(siteId, {
      lines: orderable.map((r) => r.line),
      deliveryMethod: deliveryMethod ?? null,
      deliveryArea,
      customer: details ? { name: details.name ?? "", email: details.email ?? "", phone: details.phone ?? "" } : undefined,
      address: details?.address ?? null,
      notes: details?.notes ?? null,
    });
    if (zoned && !order) {
      win?.close();
      busy.current = false;
      setPending(false);
      setError("Could not confirm delivery options. Check your details or refresh checkout and try again.");
      return;
    }

    const message: WhatsAppOrderInput = order
      ? {
          businessName: profile.business_name,
          reference: order.reference,
          items: order.items.map((i) => ({ ...i, url: urlOf(origin, i.productId) })),
          subtotalKobo: order.subtotalKobo,
          deliveryMethod: order.deliveryMethod ?? "agree",
          deliveryKobo: order.deliveryKobo,
          customer: order.deliveryAddress ? { ...details, address: order.deliveryAddress } : details ?? null,
        }
      : localMessage(origin, details);
    const link = buildWhatsAppOrderLink(whatsapp, buildWhatsAppOrderMessage(message)) ?? href;

    if (win && !win.closed) win.location.href = link;
    else window.location.href = link;
    busy.current = false;
    setPending(false);
    onNavigate?.();
  };

  if (zoned) return (
    <>
      <button type="button" className={className} onClick={onClick} disabled={pending} aria-busy={pending}>
        <IconChat size={18} /> {pending ? "Opening WhatsApp" : label}
      </button>
      {error ? <p className="gx-err" role="alert">{error}</p> : null}
    </>
  );
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer" onClick={onClick} aria-busy={pending}>
      <IconChat size={18} /> {pending ? "Opening WhatsApp" : label}
    </a>
  );
}

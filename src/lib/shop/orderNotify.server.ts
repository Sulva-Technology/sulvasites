import type { SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin } from "@/lib/billing/email.server";
import { formatEventWhen, placeOf, type SiteEvent } from "@/lib/events/core";
import { isNotifiable, sendResend } from "@/lib/inbox/notify";
import { primaryHostFor } from "@/lib/search/siteHosts.server";
import { templateSupportsShop } from "@/templates/meta";

import { buildShopOrderEmail, buildShopperOrderEmail, type OrderEmailEvent, type OrderEmailInput } from "./orderEmail";
import { notificationRecipients } from "./paymentNotify";
import { ownerLoginEmails } from "./paymentSecurity.server";
import { shopRateLimit } from "./rateLimit";

const HOUR = 60 * 60_000;

/**
 * Emails the shop and the shopper about an order. Best-effort: never throws, never fails the order.
 * WhatsApp orders cost nothing to start, so those emails are capped; paid ones always go out.
 */
export async function announceOrder(db: SupabaseClient, orderId: string, event: OrderEmailEvent): Promise<void> {
  try {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.RESEND_FROM?.trim();
    if (!apiKey || !from) {
      console.error("[shop] order emails are off: RESEND_API_KEY / RESEND_FROM not set");
      return;
    }
    const { data: o, error } = await db
      .from("orders")
      .select("id, site_id, reference, customer_name, customer_email, customer_phone, delivery_method, delivery_address, notes, subtotal_kobo, delivery_kobo, total_kobo, stock_issue")
      .eq("id", orderId)
      .maybeSingle();
    if (error || !o) throw new Error("order");
    const [items, { data: profile }, { data: site }, { data: settings }] = await Promise.all([
      db.from("order_items").select("name, variant_label, quantity, line_total_kobo").eq("order_id", o.id).order("name"),
      db.from("business_profiles").select("business_name, email, phone, address").eq("site_id", o.site_id).maybeSingle(),
      db.from("sites").select("id, slug, template_key").eq("id", o.site_id).maybeSingle(),
      db.from("shop_settings").select("pickup_note").eq("site_id", o.site_id).maybeSingle(),
    ]);
    if (items.error) throw new Error("items");
    // An error here means migration 053 hasn't run, so there are no events.
    const { data: eventItem } = await db.from("order_items").select("events(starts_at, ends_at, venue, address)").eq("order_id", o.id).not("event_id", "is", null).limit(1).maybeSingle();
    const ev = (eventItem as { events?: Pick<SiteEvent, "starts_at" | "ends_at" | "venue" | "address"> | null } | null)?.events;
    const host = ev && site ? await primaryHostFor(site as { id: string; slug: string }) : null;

    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const input: OrderEmailInput = {
      siteName: text(profile?.business_name) ?? text(site?.slug) ?? "Your shop",
      reference: o.reference,
      deliveryMethod: o.delivery_method,
      deliveryAddress: text(o.delivery_address),
      notes: text(o.notes),
      customer: { name: o.customer_name ?? "", email: o.customer_email ?? "", phone: o.customer_phone ?? "" },
      items: (items.data ?? []).map((it) => ({
        name: it.name, variantLabel: it.variant_label, quantity: it.quantity, lineTotalKobo: Number(it.line_total_kobo),
      })),
      subtotalKobo: Number(o.subtotal_kobo),
      deliveryKobo: Number(o.delivery_kobo),
      totalKobo: Number(o.total_kobo),
      stockIssue: o.stock_issue === true,
      tickets: ev ? { when: formatEventWhen(ev.starts_at, ev.ends_at), place: placeOf(ev), url: host ? `https://${host}/events/order/${o.reference}` : null } : null,
    };
    const contact = text(profile?.email);
    const shopper = text(o.customer_email);
    const key = (who: string) => `order-${event}-${who}-${o.id}`;

    const toShop = async () => {
      if (event === "refunded") return;
      if (event === "whatsapp" && (await shopRateLimit(`order-mail-shop:${o.site_id}`, 30, HOUR))) return;
      // The shop's contact email, as for enquiries. A missed order costs money, so without one the owners' logins get it.
      let to = notificationRecipients([contact]);
      if (to.length === 0) to = notificationRecipients(await ownerLoginEmails(o.site_id));
      if (to.length === 0) console.error("[shop] nobody to email about an order", { order: o.id });
      const mail = buildShopOrderEmail(event, input, `${platformOrigin()}/dashboard/${o.site_id}/${ev && !templateSupportsShop(String(site?.template_key)) ? "events" : "shop"}/orders/${o.id}`);
      await Promise.all(to.map((t, n) => sendResend({ apiKey, from, to: t, replyTo: shopper, idempotencyKey: key(`shop${n}`) }, mail)));
    };
    const toShopper = async () => {
      if (event === "attention" || !isNotifiable({ apiKey, from, to: shopper })) return;
      if (event === "whatsapp" && (await shopRateLimit(`order-mail:${shopper!.toLowerCase()}`, 3, HOUR))) return;
      const mail = buildShopperOrderEmail(event, input, {
        phone: text(profile?.phone), email: contact, pickupNote: text(settings?.pickup_note), address: text(profile?.address),
      });
      await sendResend({ apiKey, from, to: shopper!, replyTo: contact, idempotencyKey: key("shopper") }, mail);
    };
    await Promise.all([toShop(), toShopper()]);
  } catch {
    console.error("[shop] order email failed", { order: orderId });
  }
}

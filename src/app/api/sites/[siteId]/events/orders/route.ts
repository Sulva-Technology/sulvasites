import { after, NextResponse } from "next/server";

import { reportProblem } from "@/lib/alerts/report.server";
import { shopGateMessage, siteGateMessage } from "@/lib/billing/gates";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { eventOver, formatEventWhen, parseEventOrder, ticketWhatsAppText } from "@/lib/events/core";
import { eventPayment, loadSiteEvents } from "@/lib/events/load.server";
import { resolveCallbackUrl } from "@/lib/shop/callbackUrl";
import { keyRefFor } from "@/lib/shop/keyIdentity";
import { loadActiveHostnames } from "@/lib/shop/loadShop.server";
import { platformFeeKobo } from "@/lib/shop/money";
import { announceOrder } from "@/lib/shop/orderNotify.server";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { paystackRequest } from "@/lib/shop/paystack.server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { newOrderReference } from "@/lib/shop/reference";
import { clientIp } from "@/lib/shop/requestIp";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { getShopPaymentConfig } from "@/lib/shop/shopSecrets.server";
import { buildWhatsAppOrderLink } from "@/lib/shop/whatsappOrder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const UNAVAILABLE = "Tickets can't be bought here right now. Please call or message us.";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Buys or reserves event tickets. Free ones are issued at once; paid ones go to Paystack, or to WhatsApp
 * when the site can't take cards. `next` is where the buyer goes: Paystack, or the page with their tickets.
 */
export async function POST(req: Request, ctx: Ctx) {
  const limited = await shopRateLimit(`event-order:${clientIp(req)}`, 8, 60_000);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 8192) return json({ error: "Request too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseEventOrder(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const input = parsed.value;
  if (input.honeypot) return json({ error: UNAVAILABLE }, 400);

  const siteId = canonicalSiteId((await ctx.params).siteId);
  const db = requireServiceClient();
  if (!siteId || !db) return json({ error: UNAVAILABLE }, 404);
  try {
    const { data: site } = await db.from("sites").select("id, slug, status").eq("id", siteId).maybeSingle();
    if (!site || site.status !== "published") return json({ error: UNAVAILABLE }, 404);
    const sub = await loadSubscription(db, siteId, { requireReadable: true });
    if (siteGateMessage(sub, Date.now())) return json({ error: UNAVAILABLE }, 403);

    const event = (await loadSiteEvents(siteId))?.find((e) => e.id === input.eventId);
    if (!event) return json({ error: "This event is no longer listed." }, 409);
    if (eventOver(event, Date.now())) return json({ error: "This event is over." }, 409);
    const siteLimited = await shopRateLimit(`event-order-site:${siteId}`, 200, 60_000);
    if (siteLimited) return siteLimited;

    const lines = input.lines.map((l) => ({ ...l, type: event.tickets.find((t) => t.id === l.typeId) }));
    const free = input.expectedKobo === 0;
    const { data: profile } = await db.from("business_profiles").select("business_name, whatsapp").eq("site_id", siteId).maybeSingle();
    const pay = free ? null : await eventPayment(siteId, profile?.whatsapp as string | null);
    if (!free && !pay) return json({ error: UNAVAILABLE }, 409);
    if (pay === "whatsapp" && shopGateMessage(sub, "whatsapp", Date.now())) return json({ error: UNAVAILABLE }, 403);
    const payment = pay === "card" ? await getShopPaymentConfig(siteId) : null;
    if (pay === "card" && !payment) return json({ error: UNAVAILABLE }, 409);
    if (payment && !input.email) return json({ error: "Please enter your email address for the payment receipt." }, 400);

    const reference = newOrderReference();
    const orderPath = `/events/order/${reference}`;
    const page = resolveCallbackUrl({
      returnUrl: input.returnUrl, slug: site.slug as string, reference, orderPath,
      platformDomain: (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com").trim().toLowerCase(),
      customHosts: await loadActiveHostnames(db, siteId),
      fallbackOrigin: process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim() || null,
      allowLocal: process.env.NODE_ENV !== "production",
    });
    if (!page) return json({ error: UNAVAILABLE }, 500);

    const { data: order, error } = await db.rpc("create_event_order", {
      p: {
        site_id: siteId, event_id: event.id, reference, name: input.name, phone: input.phone, email: input.email,
        channel: pay === "whatsapp" ? "whatsapp" : "paystack",
        payment_mode: payment?.mode ?? null,
        paystack_key_ref: payment ? keyRefFor(payment.mode, payment.mode === "own_keys" ? payment.secret : null) : null,
        expected_kobo: input.expectedKobo,
        lines: input.lines.map((l) => ({ type_id: l.typeId, quantity: l.quantity })),
      },
    });
    if (error) {
      const left = Number(error.message) || 0;
      if (error.code === "SP409") return json({ error: left > 0 ? `Only ${left} ${error.details || "of those"} left.` : `${error.details || "That ticket"} has just sold out.`, changed: true }, 409);
      if (error.code === "SP410") return json({ error: "This event is over." }, 409);
      if (error.code === "SP404" || error.code === "SP412") return json({ error: "These tickets have just changed. Check them and try again.", changed: true }, 409);
      throw new Error("create");
    }
    const { id: orderId, total_kobo: total } = order as { id: string; total_kobo: number };

    if (free) {
      const { data: done, error: failed } = await db.rpc("mark_order_paid", { p_order: orderId, p_paystack_ref: reference, p_amount_kobo: 0 });
      if (failed || done !== "paid") throw new Error("free");
      after(() => announceOrder(db, orderId, "paid"));
      return json({ reference, next: page });
    }
    if (!payment) {
      after(() => announceOrder(db, orderId, "whatsapp"));
      const text = ticketWhatsAppText({
        business: String(profile?.business_name ?? ""), event: event.name, when: formatEventWhen(event.starts_at, event.ends_at),
        lines: lines.map((l) => ({ name: l.type?.name ?? "Ticket", quantity: l.quantity })), totalKobo: Number(total), buyer: input.name, reference, link: page,
      });
      return json({ reference, next: page, whatsapp: buildWhatsAppOrderLink(profile?.whatsapp as string | null, text) });
    }

    const init: Record<string, unknown> = {
      amount: Number(total), email: input.email, reference, currency: "NGN", callback_url: page,
      metadata: { site_id: siteId, order_id: orderId, order_reference: reference },
    };
    if (payment.mode === "platform") {
      init.subaccount = payment.subaccountCode;
      init.bearer = "subaccount";
      const { data: shop } = await db.from("shop_settings").select("platform_fee_bps").eq("site_id", siteId).maybeSingle();
      const fee = platformFeeKobo(Number(total), Number(shop?.platform_fee_bps ?? 0));
      if (fee > 0) init.transaction_charge = fee;
    }
    try {
      const result = await paystackRequest<{ authorization_url?: unknown }>("/transaction/initialize", {
        method: "POST", secret: payment.mode === "platform" ? payment.platformSecret : payment.secret, body: init,
      });
      if (typeof result?.authorization_url !== "string" || !result.authorization_url.startsWith("https://")) throw new Error("no url");
      return json({ reference, next: result.authorization_url });
    } catch (err) {
      await db.from("orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "pending");
      await reportProblem({ what: "A customer could not pay for tickets", host: req.headers.get("host"), route: "events", error: err });
      return json({ error: "We couldn't start your payment. Please try again." }, 502);
    }
  } catch (err) {
    console.error("[events] order failed", { site: siteId, step: err instanceof Error ? err.message : "error" });
    await reportProblem({ what: "A customer could not get tickets", host: req.headers.get("host"), route: "events", error: err });
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

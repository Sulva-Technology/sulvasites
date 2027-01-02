import { after, NextResponse } from "next/server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { requireServiceClient, SHOP_NOT_CONFIGURED } from "@/lib/shop/serviceClient.server";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { DELIVERY_UNDECIDED_NOTE, parseWhatsAppOrderBody } from "@/lib/shop/whatsappOrderInput";
import { priceCart } from "@/lib/shop/pricing";
import { DELIVERY_AREA_REQUIRED, quoteDelivery } from "@/lib/shop/deliveryZones";
import { announceOrder } from "@/lib/shop/orderNotify.server";
import { newOrderReference } from "@/lib/shop/reference";
import { buildCreateWhatsAppOrderArgs } from "@/lib/shop/createOrderArgs";
import { clientIp } from "@/lib/shop/requestIp";
import { loadCheckoutContext, loadPricingData } from "@/lib/shop/loadShop.server";
import { whatsAppOrdersOpen } from "@/lib/shop/checkoutMode";
import { planCheckoutMode, shopGateMessage } from "@/lib/billing/gates";
import { loadSubscription } from "@/lib/billing/subscriptions.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY_CHARS = 32 * 1024;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * Registers a bag the shopper is about to send to the business on WhatsApp as a pending order
 * (channel 'whatsapp'), priced from the database like checkout. The shop owner later confirms it
 * with "Mark completed" (complete_whatsapp_order, migration 015). No payment is taken here.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId: siteParam } = await ctx.params;
  const siteId = canonicalSiteId(siteParam);
  if (!siteId) return json({ error: "Shop not found." }, 404);

  const ipLimited = await shopRateLimit(`shop-whatsapp:${clientIp(req)}`, 10, 60_000);
  if (ipLimited) return ipLimited;

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_CHARS) return json({ error: "Request too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseWhatsAppOrderBody(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const input = parsed.value;

  const db = requireServiceClient();
  if (!db) return json({ error: SHOP_NOT_CONFIGURED }, 500);

  const subscription = await loadSubscription(db, siteId, { requireReadable: true }).catch(() => undefined);
  if (subscription === undefined) return json({ error: "This shop is temporarily unavailable. Please try again." }, 503);
  const billingGate = shopGateMessage(subscription, "whatsapp", Date.now());
  if (billingGate) return json({ error: billingGate }, 403);

  try {
    const ctxData = await loadCheckoutContext(db, siteId);
    if (!ctxData) return json({ error: "This shop is not open for orders." }, 404);
    const { settings } = ctxData;
    // Same rule as the storefront: a plan without card checkout takes WhatsApp orders even if "card only" was saved.
    const mode = planCheckoutMode(settings.checkout_mode, { status: subscription?.status ?? null, tier: subscription?.tier ?? null });
    if (!whatsAppOrdersOpen(mode)) {
      return json({ error: "This shop does not take orders on WhatsApp." }, 409);
    }

    if (input.deliveryMethod === "pickup" && !settings.pickup_enabled) {
      return json({ error: "Pickup is not available for this shop." }, 400);
    }
    // From the bag nothing is chosen yet. Delivery is certain when it's the only option; otherwise
    // the fee is left out and the order notes say it's to be agreed in the chat.
    const zoned = settings.delivery_zones.length > 0;
    if (zoned && !input.deliveryMethod) return json({ error: DELIVERY_AREA_REQUIRED }, 409);
    const undecided = input.deliveryMethod === null && settings.pickup_enabled;
    const method = input.deliveryMethod ?? "delivery";
    const delivery = quoteDelivery(settings.delivery_zones, settings.delivery_fee_kobo, method, input.deliveryArea, input.address);
    if (!delivery) return json({ error: DELIVERY_AREA_REQUIRED }, 409);

    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const { products, variants } = await loadPricingData(db, siteId, productIds, ctxData.site.sellsTickets);
    const priced = priceCart(input.lines, products, variants, { ...settings, delivery_fee_kobo: delivery.feeKobo }, undecided ? "pickup" : method);
    if (priced.problems.length > 0) {
      return json({ error: "Some items in your cart changed. Please review your cart.", problems: priced.problems }, 409);
    }
    if (priced.items.length === 0 || priced.totalKobo <= 0) return json({ error: "Your cart is empty." }, 400);

    const siteLimited = await shopRateLimit(`shop-whatsapp-site:${siteId}`, 300, 60_000);
    if (siteLimited) return siteLimited;

    const notes = [input.notes, undecided ? DELIVERY_UNDECIDED_NOTE : null].filter(Boolean).join("\n") || null;

    let reference: string | null = null;
    let orderId = "";
    for (let attempt = 0; attempt < 3 && !reference; attempt++) {
      const candidate = newOrderReference();
      const { data, error } = await db.rpc(
        "create_whatsapp_order",
        buildCreateWhatsAppOrderArgs({
          siteId,
          reference: candidate,
          customer: input.customer,
          deliveryMethod: method,
          address: delivery.address,
          notes,
          priced,
        }),
      );
      if (!error && typeof data === "string") [reference, orderId] = [candidate, data];
      else if (error?.code !== "23505") throw new Error("Could not create order");
    }
    if (!reference) throw new Error("Could not create order");
    // After the reply, so the shopper reaches WhatsApp without waiting for emails.
    after(() => announceOrder(db, orderId, "whatsapp"));

    return json({
      reference,
      deliveryMethod: undecided ? null : method,
      ...(zoned && delivery.address ? { deliveryAddress: delivery.address } : {}),
      subtotalKobo: priced.subtotalKobo,
      deliveryKobo: priced.deliveryKobo,
      totalKobo: priced.totalKobo,
      items: priced.items.map((i) => ({
        productId: i.productId,
        name: i.name,
        variantLabel: i.variantLabel,
        unitKobo: i.unitKobo,
        quantity: i.quantity,
        lineTotalKobo: i.lineTotalKobo,
      })),
    });
  } catch (err) {
    console.error("[shop] whatsapp order failed", { site: siteId, error: err instanceof Error ? err.message : "error" });
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

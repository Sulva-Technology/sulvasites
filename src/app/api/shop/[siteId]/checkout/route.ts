import { NextResponse } from "next/server";
import { createHmac, randomUUID } from "node:crypto";
import { reportProblem } from "@/lib/alerts/report.server";
import { markOrderSource } from "@/lib/marketplace/marketplace.server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { paystackRequest, PaystackError } from "@/lib/shop/paystack.server";
import { requireServiceClient, SHOP_NOT_CONFIGURED } from "@/lib/shop/serviceClient.server";
import { getShopPaymentConfig, ShopPaymentsNotConfiguredError } from "@/lib/shop/shopSecrets.server";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { parseCheckoutBody } from "@/lib/shop/checkoutInput";
import { priceCart } from "@/lib/shop/pricing";
import { DELIVERY_AREA_REQUIRED, quoteDelivery } from "@/lib/shop/deliveryZones";
import { platformFeeKobo } from "@/lib/shop/money";
import { newOrderReference } from "@/lib/shop/reference";
import { keyRefFor } from "@/lib/shop/keyIdentity";
import { buildCreateOrderArgs } from "@/lib/shop/createOrderArgs";
import { resolveCallbackUrl } from "@/lib/shop/callbackUrl";
import { clientIp } from "@/lib/shop/requestIp";
import { loadActiveHostnames, loadCheckoutContext, loadPricingData } from "@/lib/shop/loadShop.server";
import { cardCheckoutOpen } from "@/lib/shop/checkoutMode";
import { shopGateMessage } from "@/lib/billing/gates";
import { loadSubscription } from "@/lib/billing/subscriptions.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY_CHARS = 32 * 1024;
const PAYMENT_FAILED = "We couldn't start your payment. Please try again.";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function POST(req: Request, ctx: Ctx) {
  const { siteId: siteParam } = await ctx.params;
  const siteId = canonicalSiteId(siteParam);
  if (!siteId) return json({ error: "Shop not found." }, 404);
  const intentHeader = req.headers.get("idempotency-key");
  const suppliedIntent = canonicalSiteId(intentHeader);
  if (intentHeader !== null && !suppliedIntent) return json({ error: "Invalid checkout attempt." }, 400);
  const intent = suppliedIntent ?? randomUUID();

  // Cheap per-IP limit up front; the per-site backstop runs only after the request is valid and priced,
  // so garbage requests can't exhaust the site's budget and lock out real shoppers.
  const ipLimited = await shopRateLimit(`shop-checkout:${clientIp(req)}`, 10, 60_000);
  if (ipLimited) return ipLimited;

  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_CHARS) return json({ error: "Request too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseCheckoutBody(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const input = parsed.value;

  const db = requireServiceClient();
  if (!db) return json({ error: SHOP_NOT_CONFIGURED }, 500);

  try {
    const billingGate = shopGateMessage(await loadSubscription(db, siteId, { requireReadable: true }), "card", Date.now());
    if (billingGate) return json({ error: billingGate }, 403);
    const ctxData = await loadCheckoutContext(db, siteId);
    if (!ctxData) return json({ error: "This shop is not open for orders." }, 404);
    const { site, settings } = ctxData;
    if (!cardCheckoutOpen(settings.checkout_mode)) {
      return json({ error: "This shop takes orders on WhatsApp. Use the WhatsApp button to order." }, 409);
    }

    if (input.deliveryMethod === "pickup" && !settings.pickup_enabled) {
      return json({ error: "Pickup is not available for this shop." }, 400);
    }
    const delivery = quoteDelivery(settings.delivery_zones, settings.delivery_fee_kobo, input.deliveryMethod, input.deliveryArea, input.address);
    if (!delivery) return json({ error: DELIVERY_AREA_REQUIRED }, 409);
    if (input.deliveryMethod === "delivery" && settings.delivery_zones.length > 0 && delivery.feeKobo !== input.deliveryQuoteKobo) {
      return json({ error: "The delivery rate changed. Refresh checkout to see the current rate." }, 409);
    }

    // Current payment mode; its snapshot is stored on the order for verify/webhooks.
    let payment;
    try {
      payment = await getShopPaymentConfig(siteId);
    } catch (err) {
      if (err instanceof ShopPaymentsNotConfiguredError) return json({ error: SHOP_NOT_CONFIGURED }, 500);
      throw err;
    }
    if (!payment) return json({ error: "This shop can't take payments yet." }, 409);

    // Authoritative pricing from the database; client prices are never accepted.
    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const { products, variants } = await loadPricingData(db, siteId, productIds);
    const priced = priceCart(input.lines, products, variants, { ...settings, delivery_fee_kobo: delivery.feeKobo }, input.deliveryMethod);
    if (priced.problems.length > 0) {
      return json({ error: "Some items in your cart changed. Please review your cart.", problems: priced.problems }, 409);
    }
    if (priced.items.length === 0 || priced.totalKobo <= 0) {
      return json({ error: "Your cart is empty." }, 400);
    }

    const siteLimited = await shopRateLimit(`shop-checkout-site:${siteId}`, 300, 60_000);
    if (siteLimited) return siteLimited;

    const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "soothecontrols.site").trim().toLowerCase();
    const customHosts = await loadActiveHostnames(db, siteId);

    const callbackFor = (reference: string) => resolveCallbackUrl({
      returnUrl: input.returnUrl,
      slug: site.slug,
      reference,
      platformDomain,
      customHosts,
      fallbackOrigin: process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim() || null,
      allowLocal: process.env.NODE_ENV !== "production",
    });
    const keyRef = keyRefFor(payment.mode, payment.mode === "own_keys" ? payment.secret : null);
    const signingKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!signingKey) return json({ error: SHOP_NOT_CONFIGURED }, 500);
    const fingerprint = createHmac("sha256", signingKey).update(JSON.stringify([
      input, priced, keyRef, settings.platform_fee_bps, payment.mode === "platform" ? payment.subaccountCode : null,
    ])).digest("hex");
    const lease = randomUUID();
    type CheckoutAttempt = { state: "busy" | "changed" | "ended" | "initialize" | "ready"; id?: string; reference?: string; authorizationUrl?: string };
    let attempt: CheckoutAttempt | null = null;
    for (let retry = 0; retry < 3 && !attempt; retry++) {
      const reference = newOrderReference();
      if (!callbackFor(reference)) return json({ error: SHOP_NOT_CONFIGURED }, 500);
      const { data, error } = await db.rpc("begin_shop_checkout", {
        p_intent: intent,
        p_fingerprint: fingerprint,
        p_lease: lease,
        p_order: { ...buildCreateOrderArgs({
          siteId, reference, customer: input.customer, deliveryMethod: input.deliveryMethod,
          address: delivery.address, notes: input.notes, priced, paymentMode: payment.mode, keyRef,
        }), p_config_revision: payment.mode === "own_keys" ? payment.revision : null },
      });
      if (!error && data) attempt = data as CheckoutAttempt;
      else if (error?.code === "SP409") return json({ error: "Payment settings changed. Please try again." }, 409);
      else if (error?.code !== "23505") throw new Error("Could not create or resume order.");
    }
    if (!attempt) throw new Error("Could not create or resume order.");
    if (attempt.state === "busy") return json({ error: "Your previous payment attempt is still starting. Wait a moment, then try again." }, 409);
    if (attempt.state === "changed") return json({ error: "This payment attempt no longer matches your bag. Review your order before paying again." }, 409);
    if (attempt.state === "ended") return json({ error: "This payment attempt has closed. Check your previous order before starting another.", resetAttempt: true }, 409);
    if (attempt.state === "ready") return json({ authorizationUrl: attempt.authorizationUrl, reference: attempt.reference });
    if (!attempt.id || !attempt.reference) throw new Error("Missing checkout attempt order.");
    const order = { id: attempt.id, reference: attempt.reference };
    if (input.via) await markOrderSource(db, order.id);
    const callbackUrl = callbackFor(order.reference);
    if (!callbackUrl) return json({ error: SHOP_NOT_CONFIGURED }, 500);

    const initBody: Record<string, unknown> = {
      amount: priced.totalKobo,
      email: input.customer.email,
      reference: order.reference,
      currency: "NGN",
      callback_url: callbackUrl,
      metadata: { site_id: siteId, order_id: order.id },
    };
    let secret: string;
    if (payment.mode === "platform") {
      secret = payment.platformSecret;
      initBody.subaccount = payment.subaccountCode;
      initBody.bearer = "subaccount";
      const fee = platformFeeKobo(priced.totalKobo, settings.platform_fee_bps);
      // Omitted when 0. Only correct if subaccounts are created with percentage_charge 0
      // (otherwise Paystack applies the subaccount's stored percentage when this is absent).
      if (fee > 0) initBody.transaction_charge = fee;
    } else {
      secret = payment.secret;
    }

    let authorizationUrl: string;
    try {
      const init = await paystackRequest<{ authorization_url?: unknown }>("/transaction/initialize", {
        method: "POST",
        secret,
        body: initBody,
      });
      authorizationUrl = typeof init?.authorization_url === "string" ? init.authorization_url : "";
    } catch (err) {
      // Order stays pending (hidden from the inbox after 24h); never echo Paystack details to shoppers.
      console.error("[shop] paystack initialize failed", {
        order: order.id,
        status: err instanceof PaystackError ? err.status : undefined,
      });
      await reportProblem({ what: "A shopper could not pay by card", host: req.headers.get("host"), route: "checkout", error: err });
      return json({ error: PAYMENT_FAILED }, 502);
    }
    if (!authorizationUrl.startsWith("https://")) {
      console.error("[shop] paystack initialize returned no authorization url", { order: order.id });
      return json({ error: PAYMENT_FAILED }, 502);
    }

    const checkpoint = await db.from("checkout_attempts").update({ authorization_url: authorizationUrl })
      .eq("site_id", siteId).eq("intent", intent).eq("lease", lease).select("intent").single();
    if (checkpoint.error) console.error("[shop] could not save checkout authorization", { order: order.id });
    return json({ authorizationUrl, reference: order.reference });
  } catch (err) {
    console.error("[shop] checkout failed", { site: siteId, error: err instanceof Error ? err.message : "error" });
    await reportProblem({ what: "A shopper could not check out", host: req.headers.get("host"), route: "checkout", error: err });
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}

import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";

import { siteGateMessage } from "@/lib/billing/gates";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { daySlots, depositKobo, HOLD_MINUTES, lagosInstant, newBookingReference, parseBookingBody, stayRange } from "@/lib/booking/core";
import { loadBookingConfig } from "@/lib/booking/config.server";
import { announceBooking, findBooking, unitsInUse } from "@/lib/booking/server";
import { resolveCallbackUrl } from "@/lib/shop/callbackUrl";
import { keyRefFor } from "@/lib/shop/keyIdentity";
import { loadActiveHostnames } from "@/lib/shop/loadShop.server";
import { reportProblem } from "@/lib/alerts/report.server";
import { platformFeeKobo } from "@/lib/shop/money";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { paystackRequest } from "@/lib/shop/paystack.server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { clientIp } from "@/lib/shop/requestIp";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { getShopPaymentConfig } from "@/lib/shop/shopSecrets.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string }> };

const UNAVAILABLE = "Online booking isn't available right now. Please call or message us.";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function openSite(siteParam: string) {
  const siteId = canonicalSiteId(siteParam);
  const db = requireServiceClient();
  if (!siteId || !db) return null;
  const { data: site } = await db.from("sites").select("id, slug, status").eq("id", siteId).maybeSingle();
  if (!site || site.status !== "published") return null;
  if (siteGateMessage(await loadSubscription(db, siteId, { requireReadable: true }), Date.now())) return null;
  const config = await loadBookingConfig(db, siteId);
  return config ? { db, siteId, slug: site.slug as string, config } : null;
}

/** Free start times for a service on a date, or rooms left for a stay. */
export async function GET(req: Request, ctx: Ctx) {
  const limited = await shopRateLimit(`booking-look:${clientIp(req)}`, 60, 60_000);
  if (limited) return limited;
  try {
    const open = await openSite((await ctx.params).siteId);
    if (!open) return json({ error: UNAVAILABLE }, 404);
    const { db, config } = open;
    const query = new URL(req.url).searchParams;
    const date = query.get("date") ?? "";
    const checkOut = query.get("checkOut");
    const now = Date.now();

    if (checkOut) {
      const stay = stayRange(config.settings, date, checkOut, now);
      if (!stay) return json({ error: "Check your dates." }, 400);
      const rooms = config.resources.filter((r) => r.kind === "room");
      const left = await Promise.all(rooms.map(async (r) => [r.id, Math.max(0, r.capacity - (await unitsInUse(db, r.id, stay.startsAt, stay.endsAt)))] as const));
      return json({ nights: stay.nights, left: Object.fromEntries(left) });
    }

    const resource = config.resources.find((r) => r.id === query.get("resource") && r.kind === "service");
    if (!resource) return json({ error: "Choose what you are booking." }, 400);
    const slots = daySlots(config.settings, resource.duration_minutes, date, now);
    if (slots.length === 0) return json({ times: [] });
    const busy = await db.from("bookings").select("starts_at, ends_at, units, status, hold_expires_at")
      .eq("resource_id", resource.id).neq("status", "cancelled")
      .lt("starts_at", new Date(lagosInstant(date, "23:59")).toISOString())
      .gt("ends_at", new Date(lagosInstant(date, "00:00")).toISOString());
    if (busy.error) throw new Error("availability");
    const active = busy.data.filter((b) => b.status !== "held" || Date.parse(b.hold_expires_at) > now);
    const times = slots.filter((time) => {
      const start = lagosInstant(date, time);
      const end = start + resource.duration_minutes * 60_000;
      const points = [start, ...active.map((b) => Date.parse(b.starts_at)).filter((p) => p > start && p < end)];
      return points.every((p) => active.reduce((n, b) => n + (Date.parse(b.starts_at) <= p && Date.parse(b.ends_at) > p ? b.units : 0), 0) < resource.capacity);
    });
    return json({ times });
  } catch {
    return json({ error: UNAVAILABLE }, 500);
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const limited = await shopRateLimit(`booking-ip:${clientIp(req)}`, 6, 60_000);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 8192) return json({ error: "Request too large." }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = parseBookingBody(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const input = parsed.value;
  if (input.honeypot) return json({ ok: true, status: "pending" });

  try {
    const open = await openSite((await ctx.params).siteId);
    if (!open) return json({ error: UNAVAILABLE }, 404);
    const { db, siteId, slug, config } = open;
    const { settings } = config;
    const resource = config.resources.find((r) => r.id === input.resourceId);
    if (!resource) return json({ error: "That option is no longer available." }, 409);
    const now = Date.now();

    let startsAt: number;
    let endsAt: number;
    let units = 1;
    let total = resource.price_kobo;
    if (resource.kind === "room") {
      const stay = input.checkOut ? stayRange(settings, input.date, input.checkOut, now) : null;
      if (!stay) return json({ error: "Check your check-in and check-out dates." }, 400);
      ({ startsAt, endsAt } = stay);
      units = input.units;
      total = resource.price_kobo * stay.nights * units;
    } else {
      if (!input.time || !daySlots(settings, resource.duration_minutes, input.date, now).includes(input.time)) {
        return json({ error: "That time isn't open. Choose another." }, 409);
      }
      startsAt = lagosInstant(input.date, input.time);
      endsAt = startsAt + resource.duration_minutes * 60_000;
    }
    if (input.guests > resource.max_guests * units) {
      return json({ error: `This option takes up to ${resource.max_guests * units} guests.` }, 400);
    }

    const siteLimited = await shopRateLimit(`booking-site:${siteId}`, 100, 60_000);
    if (siteLimited) return siteLimited;

    // A deposit needs both a price and working Paystack settings; without them the business collects it.
    let deposit = depositKobo(total, settings.deposit_percent);
    const payment = deposit > 0 ? await getShopPaymentConfig(siteId) : null;
    if (!payment) deposit = 0;
    if (payment && !input.email) return json({ error: "Please enter your email address for the payment receipt." }, 400);

    const reference = newBookingReference(now, (max) => randomInt(max));
    const { error } = await db.rpc("create_booking", {
      p: {
        site_id: siteId,
        resource_id: resource.id,
        reference,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        units,
        guests: input.guests,
        name: input.name,
        email: input.email,
        phone: input.phone,
        note: input.note,
        total_kobo: total,
        deposit_kobo: deposit,
        status: payment ? "held" : settings.auto_confirm ? "confirmed" : "pending",
        payment_status: payment ? "unpaid" : "none",
        hold_expires_at: payment ? new Date(now + HOLD_MINUTES * 60_000).toISOString() : null,
        payment_mode: payment?.mode ?? null,
        paystack_key_ref: payment ? keyRefFor(payment.mode, payment.mode === "own_keys" ? payment.secret : null) : null,
      },
    });
    if (error) {
      if (error.code === "SP409") return json({ error: "Someone just took that. Please choose another." }, 409);
      if (error.code === "SP404") return json({ error: "That option is no longer available." }, 409);
      throw new Error("create");
    }

    if (!payment) {
      const booking = await findBooking(db, reference);
      if (booking) await announceBooking(db, booking);
      return json({ ok: true, reference, status: settings.auto_confirm ? "confirmed" : "pending" });
    }

    const release = () => db.from("bookings").update({ status: "cancelled" }).eq("reference", reference);
    const callback = resolveCallbackUrl({
      returnUrl: input.returnUrl,
      slug,
      reference,
      platformDomain: (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "soothecontrols.site").trim().toLowerCase(),
      customHosts: await loadActiveHostnames(db, siteId),
      fallbackOrigin: process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim() || null,
      allowLocal: process.env.NODE_ENV !== "production",
    })?.replace(`/shop/order/${reference}`, `/book?ref=${reference}`);
    if (!callback) {
      await release();
      return json({ error: UNAVAILABLE }, 500);
    }

    const init: Record<string, unknown> = {
      amount: deposit, email: input.email, reference, currency: "NGN", callback_url: callback,
      metadata: { site_id: siteId, booking_reference: reference },
    };
    if (payment.mode === "platform") {
      init.subaccount = payment.subaccountCode;
      init.bearer = "subaccount";
      const { data: shop } = await db.from("shop_settings").select("platform_fee_bps").eq("site_id", siteId).maybeSingle();
      const fee = platformFeeKobo(deposit, Number(shop?.platform_fee_bps ?? 0));
      if (fee > 0) init.transaction_charge = fee;
    }
    try {
      const result = await paystackRequest<{ authorization_url?: unknown }>("/transaction/initialize", {
        method: "POST",
        secret: payment.mode === "platform" ? payment.platformSecret : payment.secret,
        body: init,
      });
      if (typeof result?.authorization_url !== "string" || !result.authorization_url.startsWith("https://")) throw new Error("no url");
      return json({ ok: true, reference, status: "held", authorizationUrl: result.authorization_url });
    } catch (err) {
      await release();
      await reportProblem({ what: "A customer could not pay a booking deposit", host: req.headers.get("host"), route: "bookings", error: err });
      return json({ error: "We couldn't start your payment. Please try again." }, 502);
    }
  } catch (err) {
    console.error("[booking] submit failed", { step: err instanceof Error ? err.message : "error" });
    await reportProblem({ what: "A customer could not book", host: req.headers.get("host"), route: "bookings", error: err });
    return json({ error: UNAVAILABLE }, 500);
  }
}

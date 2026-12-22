import { NextResponse } from "next/server";

import { isBookingReference } from "@/lib/booking/core";
import { findBooking, settleBooking } from "@/lib/booking/server";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { clientIp } from "@/lib/shop/requestIp";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string; reference: string }> };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Status of one booking after the visitor returns from Paystack. Returns no personal details. */
export async function GET(req: Request, ctx: Ctx) {
  const limited = await shopRateLimit(`booking-verify:${clientIp(req)}`, 20, 60_000);
  if (limited) return limited;
  const { siteId: siteParam, reference } = await ctx.params;
  const siteId = canonicalSiteId(siteParam);
  const db = requireServiceClient();
  if (!siteId || !db || !isBookingReference(reference)) return json({ error: "Booking not found." }, 404);
  try {
    let booking = await findBooking(db, reference);
    if (!booking || booking.site_id !== siteId) return json({ error: "Booking not found." }, 404);
    if (booking.payment_status === "unpaid") {
      await settleBooking(db, booking);
      booking = (await findBooking(db, reference)) ?? booking;
    }
    return json({
      reference,
      name: booking.resource_name,
      kind: booking.kind,
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      status: booking.status,
      paymentStatus: booking.payment_status,
      needsRefund: booking.needs_refund,
      depositKobo: Number(booking.deposit_kobo),
    });
  } catch {
    return json({ error: "We couldn't check your booking just now. Please refresh in a moment." }, 500);
  }
}

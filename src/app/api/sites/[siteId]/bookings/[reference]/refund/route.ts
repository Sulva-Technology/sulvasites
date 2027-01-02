import { NextResponse } from "next/server";

import { isBookingReference } from "@/lib/booking/core";
import { findBooking } from "@/lib/booking/server";
import { REFUND_UNSURE } from "@/lib/shop/refunds";
import { bookingCanBeRefunded, bookingRefundsReady, refundableBooking, runRefund } from "@/lib/shop/refunds.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ siteId: string; reference: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** { action: "start" } refunds the deposit of a cancelled booking; { action: "check" } asks Paystack where it stands. */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId, reference } = await ctx.params;
  const actor = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!actor.ok) return actor.response;
  const limited = rateLimit(`booking-refund:${actor.userId}`, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  if (body?.action !== "start" && body?.action !== "check") return json({ error: "Unknown action." }, 400);
  if (!isBookingReference(reference)) return json({ error: "Booking not found." }, 404);
  try {
    const db = supabaseService();
    const booking = await findBooking(db, reference);
    if (!booking || booking.site_id !== siteId) return json({ error: "Booking not found." }, 404);
    if (booking.refunded_at) return json({ state: "processed" });
    if (!bookingRefundsReady(booking)) return json({ error: "Refunds for bookings aren't switched on yet. Refund this one in Paystack." }, 503);
    if (!bookingCanBeRefunded(booking)) return json({ error: "Cancel the booking first. Only a deposit that was paid can be refunded." }, 409);
    const r = await runRefund(req, db, actor, body.action, refundableBooking(db, booking));
    return json(r.body, r.status);
  } catch (err) {
    console.error("[booking] refund failed", { reference, error: err instanceof Error ? err.message : "error" });
    return json({ error: REFUND_UNSURE }, 502);
  }
}

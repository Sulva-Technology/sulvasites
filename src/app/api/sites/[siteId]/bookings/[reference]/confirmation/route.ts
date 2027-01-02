import { NextResponse } from "next/server";

import { emailCustomer } from "@/lib/booking/customerEmail.server";
import { isBookingReference } from "@/lib/booking/core";
import { findBooking } from "@/lib/booking/server";
import { shopRateLimit } from "@/lib/shop/rateLimit";
import { supabaseService } from "@/lib/supabase/admin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ siteId: string; reference: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Tells the customer by email after someone on the site's team confirms or cancels their booking. */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId, reference } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  if (!isBookingReference(reference)) return json({ error: "Booking not found." }, 404);
  try {
    const db = supabaseService();
    const booking = await findBooking(db, reference);
    if (!booking || booking.site_id !== siteId) return json({ error: "Booking not found." }, 404);
    const { status } = booking;
    if (status !== "confirmed" && status !== "cancelled") return json({ error: "That booking isn't confirmed or cancelled." }, 409);
    // Clearing out old bookings is not news to the customer.
    if (status === "cancelled" && Date.parse(booking.ends_at) < Date.now()) return json({ sent: false });
    const limited = await shopRateLimit(`booking-${status === "confirmed" ? "confirm" : "cancel"}:${reference}`, 2, 60 * 60_000);
    if (limited) return limited;
    return json({ sent: await emailCustomer(db, booking, status) });
  } catch {
    console.error("[booking] confirmation email failed", { siteId });
    return json({ error: "Could not send the email." }, 500);
  }
}

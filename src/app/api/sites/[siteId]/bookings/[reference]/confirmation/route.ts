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

/** Sends the "confirmed" email after someone on the site's team confirms a booking. */
export async function POST(req: Request, ctx: Ctx) {
  const { siteId, reference } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "staff", "admin"]);
  if (!auth.ok) return auth.response;
  if (!isBookingReference(reference)) return json({ error: "Booking not found." }, 404);
  try {
    const db = supabaseService();
    const booking = await findBooking(db, reference);
    if (!booking || booking.site_id !== siteId) return json({ error: "Booking not found." }, 404);
    if (booking.status !== "confirmed") return json({ error: "That booking isn't confirmed." }, 409);
    const limited = await shopRateLimit(`booking-confirm:${reference}`, 2, 60 * 60_000);
    if (limited) return limited;
    return json({ sent: await emailCustomer(db, booking, "confirmed") });
  } catch {
    console.error("[booking] confirmation email failed", { siteId });
    return json({ error: "Could not send the email." }, 500);
  }
}

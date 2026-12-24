import type { SupabaseClient } from "@supabase/supabase-js";

import { isNotifiable, sendResend } from "@/lib/inbox/notify";
import { shopRateLimit } from "@/lib/shop/rateLimit";

import { DEFAULT_SETTINGS } from "./core";
import { buildCustomerEmail, type CustomerEmailStage } from "./email";
import type { BookingRow } from "./server";

/** Emails the person who booked. Best-effort: false when nothing was sent, never throws. */
export async function emailCustomer(db: SupabaseClient, b: BookingRow, stage: CustomerEmailStage): Promise<boolean> {
  try {
    const apiKey = process.env.RESEND_API_KEY?.trim() || null;
    const from = process.env.RESEND_FROM?.trim() || null;
    const to = b.email?.trim() || null;
    if (to && !(apiKey && from)) console.error("[booking] customer emails are off: RESEND_API_KEY / RESEND_FROM not set");
    if (!isNotifiable({ apiKey, from, to })) return false;
    // The address is unverified, so cap what any one inbox can be sent.
    if (await shopRateLimit(`booking-mail:${to!.toLowerCase()}`, 6, 60 * 60_000)) return false;

    const [{ data: profile }, { data: site }, { data: settings }] = await Promise.all([
      db.from("business_profiles").select("business_name, email, phone, address").eq("site_id", b.site_id).maybeSingle(),
      db.from("sites").select("slug").eq("id", b.site_id).maybeSingle(),
      db.from("booking_settings").select("check_in_time, check_out_time, policy").eq("site_id", b.site_id).maybeSingle(),
    ]);
    return await sendResend(
      { apiKey: apiKey!, from: from!, to: to!, replyTo: typeof profile?.email === "string" ? profile.email.trim() : null },
      buildCustomerEmail({
        stage,
        siteName: String(profile?.business_name || site?.slug || "The business"),
        resourceName: b.resource_name,
        kind: b.kind,
        startsAt: b.starts_at,
        endsAt: b.ends_at,
        reference: b.reference,
        totalKobo: Number(b.total_kobo),
        depositKobo: Number(b.deposit_kobo),
        paid: b.payment_status === "paid",
        checkInTime: String(settings?.check_in_time || DEFAULT_SETTINGS.check_in_time),
        checkOutTime: String(settings?.check_out_time || DEFAULT_SETTINGS.check_out_time),
        policy: String(settings?.policy ?? ""),
        phone: profile?.phone ? String(profile.phone) : null,
        address: profile?.address ? String(profile.address) : null,
      }),
    );
  } catch {
    console.error("[booking] customer email failed", { booking: b.id });
    return false;
  }
}

import type { SupabaseClient } from "@supabase/supabase-js";

import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { buildNotification, isNotifiable, sendResend } from "@/lib/inbox/notify";
import { keyRefFor, keyRefMatches } from "@/lib/shop/keyIdentity";
import { paystackRequest, PaystackError } from "@/lib/shop/paystack.server";
import { getShopPaymentConfig, ShopPaymentsNotConfiguredError } from "@/lib/shop/shopSecrets.server";
import { isBlockedTestPayment } from "@/lib/shop/testMode";
import { alertSiteMembers } from "@/lib/whatsapp/runtime.server";

import { emailCustomer } from "./customerEmail.server";
import { formatNaira, formatWhen, type BookingKind } from "./core";

export async function unitsInUse(db: SupabaseClient, resourceId: string, startsAt: number, endsAt: number): Promise<number> {
  const { data, error } = await db.rpc("booking_peak", {
    p_resource: resourceId, p_start: new Date(startsAt).toISOString(), p_end: new Date(endsAt).toISOString(), p_exclude: null,
  });
  if (error || typeof data !== "number") throw new Error("availability");
  return data;
}

export type BookingRow = {
  id: string;
  site_id: string;
  reference: string;
  resource_name: string;
  kind: BookingKind;
  starts_at: string;
  ends_at: string;
  units: number;
  guests: number;
  name: string;
  email: string | null;
  phone: string;
  note: string;
  total_kobo: number;
  deposit_kobo: number;
  status: string;
  payment_status: string;
  needs_refund: boolean;
  payment_mode: "platform" | "own_keys" | null;
  paystack_key_ref: string | null;
  /** Undefined until migration 050 has run. */
  refund_reference?: string | null;
  refunded_at?: string | null;
};

export async function findBooking(db: SupabaseClient, reference: string): Promise<BookingRow | null> {
  const { data, error } = await db.from("bookings").select("*").eq("reference", reference).maybeSingle();
  if (error) throw new Error("booking lookup");
  return (data as BookingRow | null) ?? null;
}

/**
 * Verifies a deposit with Paystack and applies it once. Throws on infrastructure failures so the
 * webhook answers 5xx and Paystack retries.
 */
export async function settleBooking(db: SupabaseClient, booking: BookingRow): Promise<"paid" | "already_paid" | "conflict" | "unpaid"> {
  if (booking.payment_status === "paid") return "already_paid";
  let secret: string;
  if (booking.payment_mode === "platform") {
    const platform = process.env.PAYSTACK_SECRET_KEY;
    if (!platform) throw new ShopPaymentsNotConfiguredError();
    secret = platform;
  } else if (booking.payment_mode === "own_keys") {
    const cfg = await getShopPaymentConfig(booking.site_id, "own_keys");
    if (!cfg || cfg.mode !== "own_keys" || !keyRefMatches(booking.paystack_key_ref, keyRefFor("own_keys", cfg.secret))) return "unpaid";
    secret = cfg.secret;
  } else {
    return "unpaid";
  }

  let tx: { status?: unknown; reference?: unknown; amount?: unknown; currency?: unknown; domain?: unknown };
  try {
    tx = await paystackRequest(`/transaction/verify/${encodeURIComponent(booking.reference)}`, { secret });
  } catch (err) {
    if (err instanceof PaystackError && err.status >= 400 && err.status < 500 && err.status !== 429) return "unpaid";
    throw err;
  }
  if (tx.status !== "success" || tx.reference !== booking.reference || tx.currency !== "NGN") return "unpaid";
  if (isBlockedTestPayment(tx.domain as never, process.env.NODE_ENV)) return "unpaid";

  const { data, error } = await db.rpc("confirm_booking_payment", { p_reference: booking.reference, p_amount_kobo: Number(tx.amount) });
  if (error) throw new Error("booking settlement");
  if (data === "paid") {
    await announceBooking(db, { ...booking, payment_status: "paid" });
    return "paid";
  }
  if (data === "conflict") {
    await announceBooking(db, { ...booking, payment_status: "paid", needs_refund: true });
    return "conflict";
  }
  if (data === "already_paid") return "already_paid";
  console.error("[booking] deposit not applied", { booking: booking.id, result: data });
  return "unpaid";
}

/** Emails the customer, puts the booking in the owner's inbox and alerts them. Best-effort: never fails the booking. */
export async function announceBooking(db: SupabaseClient, b: BookingRow): Promise<void> {
  // Read the status back: paying a deposit can auto-confirm a booking that was only held.
  const current = await findBooking(db, b.reference).catch(() => null);
  const stage = b.needs_refund ? "conflict" : (current?.status ?? b.status) === "confirmed" ? "confirmed" : "received";
  await emailCustomer(db, b, stage);
  try {
    const when = formatWhen(b.kind, b.starts_at, b.ends_at);
    const money = b.payment_status === "paid" ? `Deposit paid: ${formatNaira(b.deposit_kobo)}` : `Total: ${formatNaira(b.total_kobo)}`;
    const message = [
      b.needs_refund ? "REFUND NEEDED: this payment arrived after the slot was taken." : "",
      `${b.resource_name}, ${when}`, money, `Reference: ${b.reference}`, b.note,
    ].filter(Boolean).join("\n").slice(0, 4000);
    const extra = { service: b.resource_name.slice(0, 200), date: when, reference: b.reference };

    const [{ data: row }, { data: profile }, { data: site }] = await Promise.all([
      db.from("inbox_messages").insert({ site_id: b.site_id, kind: "booking", name: b.name, email: b.email, phone: b.phone, message, extra, source_page: "/book" }).select("id").single(),
      db.from("business_profiles").select("business_name, email").eq("site_id", b.site_id).maybeSingle(),
      db.from("sites").select("slug").eq("id", b.site_id).maybeSingle(),
    ]);
    const siteName = String(profile?.business_name || site?.slug || "Your business");

    const cfg = {
      apiKey: process.env.RESEND_API_KEY?.trim() || null,
      from: process.env.RESEND_FROM?.trim() || null,
      to: typeof profile?.email === "string" ? profile.email.trim() : null,
    };
    if (isNotifiable(cfg)) {
      const origin = process.env.NEXT_PUBLIC_SITE_ORIGIN?.trim().replace(/\/+$/, "");
      await sendResend(
        { apiKey: cfg.apiKey!, from: cfg.from!, to: cfg.to!, replyTo: b.email },
        buildNotification({ siteName, kind: "booking", name: b.name, email: b.email, phone: b.phone, message, extra, dashboardUrl: origin ? `${origin}/dashboard/${b.site_id}/bookings` : null }),
      );
    }
    if (row) {
      const sub = await loadSubscription(db, b.site_id, { requireReadable: true });
      await alertSiteMembers(db, { siteId: b.site_id, siteName, sub, message: { id: row.id as string, kind: "booking", name: b.name, email: b.email, phone: b.phone, message } });
    }
  } catch {
    console.error("[booking] notification failed", { booking: b.id });
  }
}

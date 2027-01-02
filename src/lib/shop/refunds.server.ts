import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin, sendSalesEmail } from "@/lib/billing/email.server";
import { emailCustomer } from "@/lib/booking/customerEmail.server";
import type { BookingRow } from "@/lib/booking/server";

import { keyRefFor, keyRefMatches } from "./keyIdentity";
import { formatNaira } from "./money";
import { announceOrder } from "./orderNotify.server";
import { writeAuditLog } from "./paymentSecurity.server";
import { paystackRequest } from "./paystack.server";
import { checkRefund, mayRefund, startRefund, type PaystackCall, type RefundCharge, type RefundResult, type RefundState } from "./refunds";
import { shopRateLimit } from "./rateLimit";
import { getShopPaymentConfig } from "./shopSecrets.server";

/** A paid order or booking deposit, reduced to what a refund needs. */
export type Refundable = {
  siteId: string;
  paymentMode: string | null;
  keyRef: string | null | undefined;
  charge: RefundCharge;
  /** Where the owner opens it in the dashboard, after /dashboard/<site>/. */
  path: string;
  /** Saves what Paystack said. */
  save: (r: { id: string; state: RefundState } | null) => Promise<void>;
};

export type RefundReply = { status: number; body: { error?: string; state?: RefundState | "none" | "asked" } };

const ORDER = "id, site_id, status, channel, reference, paystack_reference, payment_mode, paystack_key_ref, paid_at, total_kobo, refund_reference";

/** The secret for the Paystack account the payment was made to, or null when it is gone or was replaced. */
export async function paymentSecret(siteId: string, mode: string | null, keyRef: string | null | undefined): Promise<string | null> {
  if (mode === "platform") return process.env.PAYSTACK_SECRET_KEY || null;
  if (mode !== "own_keys") return null;
  const cfg = await getShopPaymentConfig(siteId, "own_keys");
  return cfg?.mode === "own_keys" && keyRefMatches(keyRef, keyRefFor("own_keys", cfg.secret)) ? cfg.secret : null;
}

/** Strict: an error, or a database without the check, is a no. Money from the platform account rides on this. */
async function isSuper(req: Request): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const header = req.headers.get("authorization") ?? "";
  if (!url || !anonKey || !header) return false;
  const db = createClient(url, anonKey, { global: { headers: { Authorization: header } }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await db.rpc("is_super_admin");
  return !error && data === true;
}

const caller = (secret: string): PaystackCall => (path, body) => paystackRequest(path, { secret, ...(body ? { method: "POST" as const, body } : {}) });

/** One press of Refund or Check in the dashboard. The caller has already checked site membership (owner or admin). */
export async function runRefund(
  req: Request,
  db: SupabaseClient,
  actor: { userId: string; role: string; email: string | null },
  action: "start" | "check",
  t: Refundable,
): Promise<RefundReply> {
  const reply = (status: number, error: string): RefundReply => ({ status, body: { error } });
  if (action === "start") {
    const may = mayRefund(t.paymentMode, { role: actor.role, superAdmin: await isSuper(req) });
    if (may === "no") return reply(403, "Only the owner can refund a payment.");
    if (may === "ask") {
      if (await shopRateLimit(`refund-ask:${t.charge.reference}`, 1, 12 * 60 * 60_000)) return reply(429, "You've already asked us to refund this. We'll get back to you.");
      const sent = await sendSalesEmail(
        `Refund request: ${formatNaira(t.charge.amountKobo)}, ${t.charge.reference}`,
        `A shop owner asked for a full refund of a payment taken through the Sulva Sites Paystack account.\n\nAmount: ${formatNaira(t.charge.amountKobo)}\nReference: ${t.charge.reference}\nAsked by: ${actor.email ?? actor.userId}\n\nThe shop's share may already have been paid out to them, and a refund is normally taken from the platform balance. Agree how they will cover it before you refund.\n\nSuper admins can press Refund here:\n${platformOrigin()}/dashboard/${t.siteId}/${t.path}\n`,
      );
      return sent ? { status: 200, body: { state: "asked" } } : reply(503, `We couldn't send your request. Contact Sulva Sites with this reference: ${t.charge.reference}`);
    }
    // One attempt at a time: Paystack's answer takes up to 15 seconds.
    if (await shopRateLimit(`refund-start:${t.charge.reference}`, 1, 30_000)) return reply(429, "A refund was just tried. Wait half a minute, then try again.");
  }

  const secret = await paymentSecret(t.siteId, t.paymentMode, t.keyRef);
  if (!secret) return reply(409, "This payment was made to a Paystack account that is no longer connected here. Refund it in that Paystack account.");
  const call = caller(secret);
  if (action === "start") {
    // Logged before the money moves, so there is always a name against a refund.
    await writeAuditLog(db, {
      siteId: t.siteId, actorId: actor.userId, actorRole: actor.role === "owner" ? "owner" : "admin", action: "refund_started",
      detail: { reference: t.charge.reference, amount_kobo: t.charge.amountKobo },
    });
  }
  const result: RefundResult | null = action === "start" ? await startRefund(call, t.charge, `Refund for ${t.charge.reference}`) : await checkRefund(call, t.charge);
  if (result && !result.ok) return reply(result.status, result.error);
  await t.save(result);
  return { status: 200, body: { state: result ? result.state : "none" } };
}

// ---------- shop orders ----------

export type RefundOrderRow = {
  id: string; site_id: string; status: string; channel: string; reference: string; paystack_reference: string | null; payment_mode: string | null;
  paystack_key_ref: string | null; paid_at: string | null; total_kobo: number | string; refund_reference: string | null;
};

export async function findRefundOrder(db: SupabaseClient, by: { id: string; siteId: string } | { reference: string }): Promise<RefundOrderRow | null> {
  const q = db.from("orders").select(ORDER);
  const { data, error } = await ("id" in by ? q.eq("id", by.id).eq("site_id", by.siteId) : q.eq("reference", by.reference)).maybeSingle();
  if (error) throw new Error("order lookup");
  return (data as RefundOrderRow | null) ?? null;
}

export const orderCanBeRefunded = (o: RefundOrderRow) => o.channel === "paystack" && !!o.paid_at && ["paid", "fulfilled", "cancelled"].includes(o.status);

export function refundableOrder(db: SupabaseClient, o: RefundOrderRow): Refundable {
  return {
    siteId: o.site_id,
    paymentMode: o.payment_mode,
    keyRef: o.paystack_key_ref,
    charge: { reference: o.paystack_reference || o.reference, amountKobo: Number(o.total_kobo), liveOnly: process.env.NODE_ENV === "production" },
    path: `shop/orders/${o.id}`,
    save: async (r) => {
      if (r?.state === "processed") {
        // Only the write that changes the status sends the email, so the webhook and the dashboard can't both send it.
        const { data, error } = await db.from("orders").update({ status: "refunded", refund_reference: r.id, refund_verified_at: new Date().toISOString() })
          .eq("id", o.id).neq("status", "refunded").not("paid_at", "is", null).select("id").maybeSingle();
        if (error) throw new Error("order refund");
        if (data) await announceOrder(db, o.id, "refunded");
        return;
      }
      if ((r?.id ?? null) === o.refund_reference) return;
      const { error } = await db.from("orders").update({ refund_reference: r?.id ?? null }).eq("id", o.id).neq("status", "refunded");
      if (error) throw new Error("order refund");
    },
  };
}

// ---------- booking deposits ----------

/** False until migration 050 has run: a refund must never go out with nowhere to record it. */
export const bookingRefundsReady = (b: BookingRow) => b.refunded_at !== undefined;
export const bookingCanBeRefunded = (b: BookingRow) => b.payment_status === "paid" && b.status === "cancelled" && !b.refunded_at && Number(b.deposit_kobo) > 0;

export function refundableBooking(db: SupabaseClient, b: BookingRow): Refundable {
  return {
    siteId: b.site_id,
    paymentMode: b.payment_mode,
    keyRef: b.paystack_key_ref,
    charge: { reference: b.reference, amountKobo: Number(b.deposit_kobo), liveOnly: process.env.NODE_ENV === "production" },
    path: "bookings",
    save: async (r) => {
      if (r?.state === "processed") {
        const { data, error } = await db.from("bookings").update({ refund_reference: r.id, refunded_at: new Date().toISOString(), needs_refund: false })
          .eq("id", b.id).is("refunded_at", null).select("id").maybeSingle();
        if (error) throw new Error("booking refund");
        if (data) await emailCustomer(db, b, "refunded");
        return;
      }
      if ((r?.id ?? null) === (b.refund_reference ?? null)) return;
      const { error } = await db.from("bookings").update({ refund_reference: r?.id ?? null }).eq("id", b.id).is("refunded_at", null);
      if (error) throw new Error("booking refund");
    },
  };
}

/** After a refund webhook: reads the refund from Paystack with the key that signed the webhook, and saves it. */
export async function syncRefund(secret: string, t: Refundable): Promise<string> {
  const result = await checkRefund(caller(secret), t.charge);
  if (result && !result.ok) return "ignored";
  await t.save(result);
  return result ? result.state : "none";
}

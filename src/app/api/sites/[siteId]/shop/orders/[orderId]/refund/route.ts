import { NextResponse } from "next/server";
import { keyRefFor, keyRefMatches } from "@/lib/shop/keyIdentity";
import { paystackRequest } from "@/lib/shop/paystack.server";
import { canonicalSiteId } from "@/lib/shop/paymentInput";
import { findRefundOrder, orderCanBeRefunded, refundableOrder, runRefund } from "@/lib/shop/refunds.server";
import { REFUND_UNSURE } from "@/lib/shop/refunds";
import { checkCardRefund } from "@/lib/shop/refundVerification";
import { getShopPaymentConfig } from "@/lib/shop/shopSecrets.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * { action: "start" } refunds the whole payment through Paystack; { action: "check" } asks Paystack where it stands.
 * { refundId } records a refund the owner already made in the Paystack dashboard.
 */
export async function POST(req: Request, ctx: { params: Promise<{ siteId: string; orderId: string }> }) {
  const { siteId: siteParam, orderId: orderParam } = await ctx.params;
  const siteId = canonicalSiteId(siteParam);
  const orderId = canonicalSiteId(orderParam);
  if (!siteId || !orderId) return json({ error: "Order not found." }, 404);
  const actor = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!actor.ok) return actor.response;
  const limited = rateLimit(`shop-refund-check:${actor.userId}`, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await req.json().catch(() => null) as { refundId?: unknown; action?: unknown } | null;
  if (body?.action === "start" || body?.action === "check") {
    try {
      const db = supabaseService();
      const order = await findRefundOrder(db, { id: orderId, siteId });
      if (!order) return json({ error: "Order not found." }, 404);
      if (order.status === "refunded") return json({ state: "processed" });
      if (!orderCanBeRefunded(order)) return json({ error: "Only a paid card order can be refunded." }, 409);
      const r = await runRefund(req, db, actor, body.action, refundableOrder(db, order));
      return json(r.body, r.status);
    } catch (err) {
      console.error("[shop] refund failed", { order: orderId, error: err instanceof Error ? err.message : "error" });
      return json({ error: REFUND_UNSURE }, 502);
    }
  }
  const refundId = typeof body?.refundId === "string" ? body.refundId.trim() : "";
  if (!/^[1-9]\d{0,14}$/.test(refundId)) return json({ error: "Enter the numeric refund ID shown in Paystack." }, 400);

  const db = supabaseService();
  try {
    const { data: order, error } = await db.from("orders")
      .select("status, channel, reference, paystack_reference, payment_mode, paystack_key_ref, paid_at, total_kobo, refund_reference")
      .eq("site_id", siteId).eq("id", orderId).maybeSingle();
    if (error) throw error;
    if (!order || order.channel !== "paystack") return json({ error: "Card order not found." }, 404);
    if (order.status === "refunded" && order.refund_reference === refundId) return json({ ok: true });
    if (!order.paid_at || !["paid", "fulfilled", "cancelled"].includes(order.status)) {
      return json({ error: "Only a paid card order can be verified for a refund." }, 409);
    }

    let secret = order.payment_mode === "platform" ? process.env.PAYSTACK_SECRET_KEY : undefined;
    if (order.payment_mode === "own_keys") {
      const config = await getShopPaymentConfig(siteId, "own_keys");
      if (config?.mode === "own_keys" && keyRefMatches(order.paystack_key_ref, keyRefFor("own_keys", config.secret))) secret = config.secret;
    }
    if (!secret) return json({ error: "The original Paystack credentials are unavailable. Contact support to reconcile this order." }, 409);
    const reference = order.paystack_reference || order.reference;
    const [refund, transaction] = await Promise.all([
      paystackRequest<Parameters<typeof checkCardRefund>[0]>(`/refund/${refundId}`, { secret }),
      paystackRequest<Parameters<typeof checkCardRefund>[1]>(`/transaction/verify/${encodeURIComponent(reference)}`, { secret }),
    ]);
    const problem = checkCardRefund(refund, transaction, { refundId, reference, totalKobo: Number(order.total_kobo), liveOnly: process.env.NODE_ENV === "production" });
    if (problem) return json({ error: problem }, 409);
    const saved = await db.from("orders").update({ status: "refunded", refund_reference: refundId, refund_verified_at: new Date().toISOString() })
      .eq("id", orderId).eq("site_id", siteId).eq("status", order.status).eq("paid_at", order.paid_at).select("id").maybeSingle();
    if (saved.error) throw saved.error;
    if (!saved.data) return json({ error: "The order changed. Refresh it before trying again." }, 409);
    return json({ ok: true });
  } catch {
    return json({ error: "Could not verify and record this refund. Check the ID and try again." }, 502);
  }
}

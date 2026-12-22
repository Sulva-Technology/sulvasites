// Starts a Paystack subscription checkout for a site. Shared by the dashboard billing route and the
// WhatsApp trial nudge. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin } from "@/lib/billing/email.server";
import { initializeCheckout } from "@/lib/billing/paystackBilling.server";
import { newBillingReference } from "@/lib/billing/reference";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import type { PayMethod } from "@/lib/billing/webhookEvents";
import { isOfferedTier, planId, priceBookFor, type Interval, type Tier } from "@/lib/marketing/pricing";

export type CheckoutResult = { ok: true; url: string } | { ok: false; status: number; error: string };

export async function startPlanCheckout(
  db: SupabaseClient,
  i: { siteId: string; email: string; tier: Tier; interval: Interval; method?: PayMethod },
): Promise<CheckoutResult> {
  const method = i.method ?? "card";
  if (method === "transfer" && i.interval !== "annually") return { ok: false, status: 400, error: "Bank transfer is for yearly plans. Pick Yearly, or pay by card." };
  const sub = await loadSubscription(db, i.siteId);
  if (!sub || sub.status === "manual") return { ok: false, status: 409, error: "This site is billed by Sulvatech directly." };
  if (sub.blocked) return { ok: false, status: 403, error: "This site is on hold. Please contact Sulvatech." };
  // A plan no longer offered stays available only to sites already on it.
  if (!isOfferedTier(i.tier) && i.tier !== sub.tier) return { ok: false, status: 400, error: "That plan isn't available. Please pick another plan." };

  // Founding (and earlier launch) subscribers keep their prices for life, even after the promo ends.
  const book = priceBookFor(sub.plan_id);
  const id = planId(i.tier, i.interval, book.launch, book.version);
  const { data: plan } = await db.from("billing_plans").select("id, price_kobo, paystack_plan_code").eq("id", id).maybeSingle();
  if (!plan?.paystack_plan_code) return { ok: false, status: 503, error: "Plans are not set up yet. Please try again later." };

  const reference = newBillingReference();
  const { error: pendErr } = await db.from("billing_events").insert({
    event_key: reference, kind: "checkout", site_id: i.siteId, plan_id: plan.id, amount_kobo: plan.price_kobo, status: "pending",
  });
  if (pendErr) return { ok: false, status: 500, error: "Could not start checkout." };

  try {
    const init = await initializeCheckout({
      email: i.email,
      amountKobo: Number(plan.price_kobo),
      reference,
      method,
      callbackUrl: `${platformOrigin()}/dashboard/${i.siteId}/billing?ref=${reference}`,
      metadata: { kind: "subscription", siteId: i.siteId, planId: plan.id },
    });
    return { ok: true, url: init.authorization_url };
  } catch (err) {
    console.error("[billing] initialize failed", err instanceof Error ? err.message : "error");
    return { ok: false, status: 502, error: "Could not reach Paystack. Please try again." };
  }
}

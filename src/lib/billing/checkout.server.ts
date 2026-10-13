// Starts a Paystack subscription checkout for a site. Shared by the dashboard billing route and the
// WhatsApp trial nudge. Server only.
import type { SupabaseClient } from "@supabase/supabase-js";

import { platformOrigin } from "@/lib/billing/email.server";
import { initializeCheckout } from "@/lib/billing/paystackBilling.server";
import { newBillingReference } from "@/lib/billing/reference";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { isOfferedTier, isPromoActive, parsePlanId, planId, type Interval, type Tier } from "@/lib/marketing/pricing";

export type CheckoutResult = { ok: true; url: string } | { ok: false; status: number; error: string };

export async function startPlanCheckout(
  db: SupabaseClient,
  i: { siteId: string; email: string; tier: Tier; interval: Interval },
): Promise<CheckoutResult> {
  const sub = await loadSubscription(db, i.siteId);
  if (!sub || sub.status === "manual") return { ok: false, status: 409, error: "This site is billed by Sulvatech directly." };
  if (sub.blocked) return { ok: false, status: 403, error: "This site is on hold. Please contact Sulvatech." };
  // Paused plans (Starter) stay available only to sites already on them.
  if (!isOfferedTier(i.tier) && i.tier !== sub.tier) return { ok: false, status: 400, error: "That plan isn't available. Pick Business or Commerce." };

  // Launch subscribers keep launch pricing for life, even after the promo ends.
  const launch = isPromoActive() || (sub.plan_id ? parsePlanId(sub.plan_id)?.launch === true : false);
  const id = planId(i.tier, i.interval, launch);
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
      callbackUrl: `${platformOrigin()}/dashboard/${i.siteId}/billing?ref=${reference}`,
      metadata: { kind: "subscription", siteId: i.siteId, planId: plan.id },
    });
    return { ok: true, url: init.authorization_url };
  } catch (err) {
    console.error("[billing] initialize failed", err instanceof Error ? err.message : "error");
    return { ok: false, status: 502, error: "Could not reach Paystack. Please try again." };
  }
}

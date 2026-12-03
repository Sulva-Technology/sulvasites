import { after, NextResponse } from "next/server";

import { deliverOneDomainRequest } from "@/lib/billing/domainRequestDelivery.server";
import { manageLink, verifyTransaction } from "@/lib/billing/paystackBilling.server";
import { processSubscriptionCancellation } from "@/lib/billing/cancellation.server";
import { isBillingReference } from "@/lib/billing/reference";
import { daysLeft, isLive } from "@/lib/billing/subscriptionState";
import { billingContactFor, loadSubscription } from "@/lib/billing/subscriptions.server";
import { settleFirstCharge } from "@/lib/billing/webhook.server";
import { parseBillingEvent } from "@/lib/billing/webhookEvents";
import { intervalPrice, isPromoActive, offeredPlans, parsePlanId, planId, type OfferedPlan } from "@/lib/marketing/pricing";
import { supabaseService } from "@/lib/supabase/admin.server";
import { rateLimit } from "@/lib/supabase/requireAdmin.server";
import { requireSiteRole } from "@/lib/supabase/requireSiteRole.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Settling a first charge makes several Paystack calls; a stale settling claim is reclaimable after 5 min.
export const maxDuration = 60;

type Ctx = { params: Promise<{ siteId: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const HISTORY_PAGE_SIZE = 20;
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/**
 * The prices checkout will charge: launch pricing while the promo runs, and for sites already on a
 * launch plan even after it ends (their launch price is kept).
 */
function plansFor(now: Date, currentPlanId: string | null | undefined, currentTier: string | null | undefined): OfferedPlan[] {
  const plans = offeredPlans(now, currentTier);
  if (isPromoActive(now) || !parsePlanId(currentPlanId)?.launch) return plans;
  return plans.map((p) => ({
    ...p,
    id: planId(p.tier, p.interval, true),
    launch: true,
    price: intervalPrice(p.tier, p.interval, true),
  }));
}

export async function GET(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner", "admin"]);
  if (!auth.ok) return auth.response;
  const db = supabaseService();

  // Back from Paystack: settle now instead of waiting for the webhook.
  const params = new URL(req.url).searchParams;
  const ref = params.get("verify");
  const historyPage = Number(params.get("historyPage") ?? 0);
  if (!Number.isSafeInteger(historyPage) || historyPage < 0 || historyPage > 1_000_000) {
    return json({ error: "Invalid payment history page." }, 400);
  }
  const checkout = ref && isBillingReference(ref)
    ? await db.from("billing_events").select("status").eq("event_key", ref).eq("site_id", siteId).eq("kind", "checkout").maybeSingle()
    : null;
  let paymentStatus = ref ? (checkout?.error ? "pending" : checkout?.data ? "pending" : "unavailable") : null;
  if (checkout?.data?.status === "paid") paymentStatus = "confirmed";
  if (checkout?.data?.status === "mismatch") paymentStatus = "review";
  if (ref && checkout?.data && paymentStatus === "pending" && !rateLimit(`billing-verify:${auth.userId}`, { limit: 10, windowMs: 10 * 60_000 })) {
    try {
      const tx = await verifyTransaction(ref);
      if (tx.status === "failed" || tx.status === "abandoned") paymentStatus = "failed";
      if (tx.status === "success") {
        const ev = parseBillingEvent({ event: "charge.success", data: tx });
        if (ev.kind === "first_charge" && ev.reference === ref) {
          const result = await settleFirstCharge(db, ev);
          if (result === "settled" || result === "already") paymentStatus = "confirmed";
          if (result === "mismatch") paymentStatus = "review";
        }
      }
    } catch (err) {
      console.error("[billing] verify failed", err instanceof Error ? err.message : "error");
    }
  }

  const sub = await loadSubscription(db, siteId);
  const [events, domains, cancellation, billingContact] = await Promise.all([
    db.from("billing_events").select("kind, amount_kobo, status, plan_id, created_at", { count: "exact" })
      .eq("site_id", siteId).neq("status", "pending").order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(historyPage * HISTORY_PAGE_SIZE, (historyPage + 1) * HISTORY_PAGE_SIZE - 1),
    db.from("domain_requests").select("desired_name, status, renews_at").eq("site_id", siteId).order("created_at", { ascending: false }),
    sub?.paystack_subscription_code ? db.from("subscription_cancellations").select("subscription_code")
      .eq("site_id", siteId).eq("subscription_code", sub.paystack_subscription_code).is("completed_at", null).maybeSingle() : null,
    sub && auth.role === "owner" ? billingContactFor(db, sub).catch(() => null) : null,
  ]);
  const now = Date.now();
  return json({
    paymentStatus,
    cancellationPending: !!cancellation?.data,
    billingContact: billingContact ? (billingContact === auth.userId ? "you" : "another-owner") : null,
    historyUnavailable: !!events.error,
    historyHasNext: (historyPage + 1) * HISTORY_PAGE_SIZE < (events.count ?? 0),
    domainsUnavailable: !!domains.error,
    subscription: sub && {
      status: sub.status, tier: sub.tier, interval: sub.interval, plan_id: sub.plan_id,
      trial_ends_at: sub.trial_ends_at, current_period_end: sub.current_period_end,
      grace_ends_at: sub.grace_ends_at, hasCard: !!sub.paystack_subscription_code,
    },
    live: sub ? isLive(sub, now) : true,
    trialDaysLeft: sub ? daysLeft(sub.trial_ends_at, now) : 0,
    plans: plansFor(new Date(now), sub?.plan_id, sub?.tier),
    events: events.data ?? [],
    domainRequests: domains.data ?? [],
    role: auth.role,
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const { siteId } = await ctx.params;
  const auth = await requireSiteRole(req, siteId, ["owner"]);
  if (!auth.ok) return auth.response;
  const limited = rateLimit(`billing-action:${auth.userId}`, { limit: 20, windowMs: 10 * 60_000 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { action?: string; desiredName?: string } | null;
  const db = supabaseService();
  const sub = await loadSubscription(db, siteId);

  if (body?.action === "billing-contact") {
    if (!sub || !auth.email) return json({ error: "Your account cannot receive billing emails for this site." }, 409);
    const saved = await db.from("site_subscriptions").update({ billing_contact_id: auth.userId })
      .eq("site_id", siteId).select("site_id").single();
    if (saved.error) return json({ error: "Could not save your billing contact." }, 500);
    return json({ ok: true });
  }

  if (body?.action === "domain") {
    const name = (body.desiredName ?? "").trim().toLowerCase();
    if (!DOMAIN_RE.test(name) || name.length > 100) return json({ error: "Enter a domain like yourbusiness.com.ng." }, 400);
    const { data, error } = await db.rpc("enqueue_domain_request", { p_site: siteId, p_user: auth.userId, p_name: name });
    if (error || !data?.id) return json({ error: "Could not record your request." }, 500);
    const requestId = String(data.id);
    after(async () => { await deliverOneDomainRequest(db, requestId); });
    return json({ ok: true, existing: data.created !== true });
  }

  if (!sub?.paystack_subscription_code) return json({ error: "There's no active card subscription on this site." }, 409);

  if (body?.action === "manage") {
    try {
      return json({ url: await manageLink(sub.paystack_subscription_code) });
    } catch {
      return json({ error: "Could not open card settings. Please try again." }, 502);
    }
  }

  if (body?.action === "cancel") {
    // A paused/archived/cancelling site has nothing renewing; cancelling it would only rewrite its status.
    if (!["active", "past_due"].includes(sub.status)) return json({ error: "There's no active subscription to cancel." }, 409);
    const { data: secret } = await db.from("billing_secrets").select("email_token").eq("site_id", siteId).maybeSingle();
    if (!secret?.email_token) return json({ error: "Could not cancel. Please contact Sulvatech." }, 500);
    const queued = await db.from("subscription_cancellations").upsert({
      subscription_code: sub.paystack_subscription_code, site_id: siteId, email_token: secret.email_token,
    }, { onConflict: "subscription_code", ignoreDuplicates: true });
    if (queued.error) return json({ error: "Could not record your cancellation request. Please try again." }, 503);
    const completed = await processSubscriptionCancellation(db, sub.paystack_subscription_code);
    return json({ ok: true, pending: !completed }, completed ? 200 : 202);
  }

  return json({ error: "Unknown action." }, 400);
}

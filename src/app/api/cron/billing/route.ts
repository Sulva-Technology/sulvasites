import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { reportIfFailed } from "@/lib/alerts/report.server";
import { sendLifecycleEmail, sendSalesEmail } from "@/lib/billing/email.server";
import { ensureSubscriptionDisabled } from "@/lib/billing/paystackBilling.server";
import { retrySubscriptionCancellations } from "@/lib/billing/cancellation.server";
import { deliverDomainRequests } from "@/lib/billing/domainRequestDelivery.server";
import { emailsDue } from "@/lib/billing/lifecycle";
import { ARCHIVE_AFTER_PAUSE_DAYS, DAY_MS, sweepStatus } from "@/lib/billing/subscriptionState";
import { restoreBillingSuspension, SUB_COLUMNS, type SubscriptionRow } from "@/lib/billing/subscriptions.server";
import { supabaseService } from "@/lib/supabase/admin.server";
import { sendTrialNudge } from "@/lib/whatsapp/trialNudge.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Best effort: stop an archived site's Paystack subscription so it cannot charge again. On success
 * the code is cleared, so a later plan checkout does not try (and fail) to disable it again.
 */
async function disableArchived(db: SupabaseClient, siteId: string, code: string, dueAt: string): Promise<void> {
  try {
    const { data: claimed, error: claimError } = await db.from("site_subscriptions")
      .update({ archive_cancel_retry_at: new Date(Date.now() + 3_600_000).toISOString() })
      .eq("site_id", siteId).eq("status", "archived").eq("paystack_subscription_code", code)
      .lte("archive_cancel_retry_at", dueAt).select("site_id").maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return;
    const { data: secret, error } = await db.from("billing_secrets").select("email_token").eq("site_id", siteId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!secret?.email_token) {
      console.error("[billing] cron archive: no stored token to disable subscription", { site_id: siteId, code });
      return;
    }
    await ensureSubscriptionDisabled(code, secret.email_token as string);
    const { error: clearErr } = await db
      .from("site_subscriptions")
      .update({ paystack_subscription_code: null })
      .eq("site_id", siteId)
      .eq("status", "archived")
      .eq("paystack_subscription_code", code);
    if (clearErr) console.error("[billing] cron archive: subscription code not cleared", { site_id: siteId, error: clearErr.message });
  } catch (err) {
    console.error("[billing] cron archive: subscription not disabled", { site_id: siteId, code, error: err instanceof Error ? err.message : "error" });
  }
}

export async function GET(req: Request) {
  return reportIfFailed("The daily billing job failed", req, await run(req));
}

async function run(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = supabaseService();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiringOrders = db.rpc("expire_stale_pending_orders", { p_hours: 24 }).then((result) => {
    if (result.error) console.error("[shops] pending order expiry failed", result.error.code);
    return Number(result.data ?? 0);
  });
  const queuedCancellations = retrySubscriptionCancellations(db);
  const domainNotices = deliverDomainRequests(db);

  const recoverable = await db.from("site_subscriptions").select("site_id")
    .eq("suspended_by_billing", true).eq("blocked", false)
    .or(`status.in.(manual,active),and(status.eq.trialing,trial_ends_at.gt.${nowIso}),and(status.eq.past_due,grace_ends_at.gt.${nowIso}),and(status.eq.cancelling,current_period_end.gt.${nowIso})`)
    .order("updated_at").limit(25);
  if (recoverable.error) console.error("[billing] could not load sites to restore", recoverable.error.message);
  const restored = (await Promise.all((recoverable.data ?? []).map((row) => restoreBillingSuspension(db, row.site_id)))).filter(Boolean).length;

  const retry = await db.from("site_subscriptions").select("site_id, paystack_subscription_code")
    .eq("status", "archived").not("paystack_subscription_code", "is", null)
    .lte("archive_cancel_retry_at", nowIso).order("archive_cancel_retry_at").order("site_id").limit(5);
  if (retry.error) console.error("[billing] could not load pending cancellations", retry.error.message);
  await Promise.all((retry.data ?? []).map(async (row) => {
    if (row.paystack_subscription_code) await disableArchived(db, row.site_id, row.paystack_subscription_code, nowIso);
  }));
  const cancellations = await queuedCancellations;
  await domainNotices;
  const expiredOrders = await expiringOrders;
  const purgedKeys = await db.rpc("purge_drained_shop_keys");
  if (purgedKeys.error) console.error("[shops] pending key removal failed", purgedKeys.error.code);
  const purgedRateLimits = await db.rpc("purge_route_limits");
  if (purgedRateLimits.error) console.error("[rate-limit] retention failed", purgedRateLimits.error.code);
  const expiredReservations = await db.from("ai_usage_reservations").delete().lt("expires_at", nowIso);
  if (expiredReservations.error) console.error("[assistant] reservation retention failed", expiredReservations.error.code);

  const { data, error } = await db
    .from("site_subscriptions")
    .select(SUB_COLUMNS)
    .in("status", ["trialing", "past_due", "cancelling", "paused"])
    .order("billing_swept_at", { ascending: true, nullsFirst: true }).order("site_id")
    .limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let swept = 0;
  let emailed = 0;
  let nudged = 0;
  let inspected = 0;
  for (const row of (data ?? []) as SubscriptionRow[]) {
    if (inspected > 0 && Date.now() - now > 36_000) break;
    try {
      let sub = row;
      const next = sweepStatus(sub, now);
      if (next) {
        // Suspend the site before archiving: the cron never reloads an archived row, so a failed
        // suspend must leave the subscription unchanged for the next run to retry. A site that is
        // already suspended (e.g. by an admin) is left alone and not marked as billing-suspended.
        let suspendedNow = false;
        if (next === "archived") {
          const { data: suspended, error: siteErr } = await db
            .from("sites")
            .update({ status: "suspended" })
            .eq("id", sub.site_id)
            .eq("status", "published")
            .select("id");
          if (siteErr) {
            console.error("[billing] cron suspend site failed", { site_id: sub.site_id, error: siteErr.message });
            continue;
          }
          suspendedNow = !!suspended?.length;
        }
        const patch: Record<string, unknown> =
          next === "paused" ? { status: next, paused_at: nowIso }
            : { status: next, archive_cancel_retry_at: nowIso, ...(suspendedNow ? { suspended_by_billing: true } : {}) };
        // Conditional on the old status so a webhook that landed meanwhile wins.
        const { data: updated, error: upErr } = await db
          .from("site_subscriptions")
          .update(patch)
          .eq("site_id", sub.site_id)
          .eq("status", sub.status)
          .select("site_id");
        if (upErr) console.error("[billing] cron status update failed", { site_id: sub.site_id, error: upErr.message });
        if (upErr || !updated?.length) {
          if (suspendedNow) {
            // Not archived after all: undo this run's suspend, but only if still suspended, so a reactivated site stays live.
            const { error: revertErr } = await db
              .from("sites")
              .update({ status: "published" })
              .eq("id", sub.site_id)
              .eq("status", "suspended");
            if (revertErr) console.error("[billing] cron unsuspend site failed", { site_id: sub.site_id, error: revertErr.message });
          }
          continue;
        }
        if (next === "archived" && sub.paystack_subscription_code) await disableArchived(db, sub.site_id, sub.paystack_subscription_code, nowIso);
        sub = { ...sub, ...patch } as SubscriptionRow;
        swept++;
      }
      for (const key of emailsDue(sub, now)) {
        if (await sendLifecycleEmail(db, sub.site_id, key)) emailed++;
        // Day 5 of the trial: owners who linked WhatsApp also get a one-tap Paystack link there.
        if (key === "trial_ending") nudged += await sendTrialNudge(db, sub.site_id, now);
      }
    } catch (err) {
      console.error("[billing] cron row failed", { site_id: row.site_id, error: err instanceof Error ? err.message : "error" });
    } finally {
      const checkpoint = await db.from("site_subscriptions").update({ billing_swept_at: nowIso }).eq("site_id", row.site_id);
      if (checkpoint.error) console.error("[billing] sweep checkpoint failed", { site_id: row.site_id, code: checkpoint.error.code });
      inspected++;
    }
  }

  const soon = new Date(now + 30 * DAY_MS).toISOString().slice(0, 10);
  const { data: domains, error: domErr } = await db
    .from("domain_requests")
    .select("id, site_id, desired_name, renews_at")
    .eq("status", "active")
    .lte("renews_at", soon)
    .is("renewal_reminded_at", null).order("renews_at").limit(10);
  if (domErr) console.error("[billing] cron domain query failed", { error: domErr.message });
  let domainReminders = 0;
  await Promise.all((domains ?? []).map(async (d) => {
    const sent = await sendSalesEmail(
      `Domain renewal due: ${d.desired_name}`,
      `${d.desired_name} renews on ${d.renews_at}.\nSend the owner a payment link, renew it, then set the new renewal date in Admin → Billing.\nSite: ${d.site_id}`,
    );
    if (sent) {
      const { error: remErr } = await db.from("domain_requests").update({ renewal_reminded_at: nowIso }).eq("id", d.id);
      if (remErr) console.error("[billing] cron renewal mark failed", { domain_id: d.id, error: remErr.message });
      domainReminders++;
    }
  }));

  // WhatsApp retention (migration 021): message log 90 days, link codes 1 day, resolved actions 30 days.
  // Missing tables (migration not run yet) are ignored.
  const day = 24 * 60 * 60_000;
  for (const [table, column, cutoff] of [
    ["wa_messages", "created_at", now - 90 * day],
    ["wa_link_codes", "created_at", now - day],
    ["wa_pending_actions", "expires_at", now - 30 * day],
  ] as const) {
    const { error: purgeErr } = await db.from(table).delete().lt(column, new Date(cutoff).toISOString());
    if (purgeErr && purgeErr.code !== "42P01" && purgeErr.code !== "PGRST205") {
      console.error("[billing] cron whatsapp purge failed", { table, error: purgeErr.message });
    }
  }

  const transitions = await db.rpc("billing_sweep_overdue", {
    p_now: nowIso,
    p_archive_after_days: ARCHIVE_AFTER_PAUSE_DAYS,
  }).maybeSingle<{ oldest_due_at: string | null; missing_deadline_count: number }>();
  if (transitions.error) console.error("[billing] overdue sweep metrics unavailable", transitions.error.code);
  const oldestDueAt = transitions.data?.oldest_due_at ?? null;
  const oldestDueAgeSeconds = oldestDueAt ? Math.max(0, Math.floor((now - Date.parse(oldestDueAt)) / 1000)) : null;
  const missingDeadlineCount = transitions.data?.missing_deadline_count ?? null;
  if ((oldestDueAgeSeconds ?? 0) >= DAY_MS / 1000 || (missingDeadlineCount ?? 0) > 0) {
    console.warn("[billing] lifecycle transitions overdue", { oldestDueAt, oldestDueAgeSeconds, missingDeadlineCount });
  }
  return NextResponse.json({
    swept, inspected, emailed, nudged, domainReminders, restored, cancellations, expiredOrders,
    oldestDueAt, oldestDueAgeSeconds, missingDeadlineCount,
  });
}

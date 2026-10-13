// Sends the trial-ending nudge to a site's linked owners. Called by the daily billing cron. Never throws.
import type { SupabaseClient } from "@supabase/supabase-js";

import { startPlanCheckout } from "@/lib/billing/checkout.server";
import { daysLeft } from "@/lib/billing/subscriptionState";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { isInterval, isTier } from "@/lib/marketing/pricing";

import { selectRecipients } from "./alerts";
import { sendTemplate } from "./cloudApi";
import { waConfig } from "./runtime.server";
import { supabaseWaStore } from "./store.server";
import { buildTrialNudge, NUDGE_DEDUPE_MS } from "./trialNudge";

export async function sendTrialNudge(db: SupabaseClient, siteId: string, now = Date.now()): Promise<number> {
  try {
    const sub = await loadSubscription(db, siteId);
    if (!sub || sub.status !== "trialing") return 0;
    const store = supabaseWaStore(db);
    if ((await store.countOutbound(siteId, "trial_nudge", new Date(now - NUDGE_DEDUPE_MS).toISOString())) > 0) return 0;

    const members = await store.siteMembers(siteId);
    const recipients = selectRecipients(members, await store.contactsFor(members.map((m) => m.userId)), false);
    if (recipients.length === 0) return 0;

    let checkoutUrl: string | null = null;
    if (sub.owner_id && isTier(sub.tier) && isInterval(sub.interval)) {
      const { data } = await db.auth.admin.getUserById(sub.owner_id);
      const email = data.user?.email;
      if (email) {
        const res = await startPlanCheckout(db, { siteId, email, tier: sub.tier, interval: sub.interval });
        if (res.ok) checkoutUrl = res.url;
      }
    }
    const { data: profile } = await db.from("business_profiles").select("business_name").eq("site_id", siteId).maybeSingle();
    const template = buildTrialNudge({
      businessName: (profile?.business_name as string | undefined) ?? "",
      daysLeft: daysLeft(sub.trial_ends_at, now),
      checkoutUrl,
      siteId,
    });

    const cfg = waConfig();
    let sent = 0;
    for (const r of recipients) {
      const result = await sendTemplate(cfg, r.phone, template);
      if (result.ok) sent++;
      await store.logOutbound({ phone: r.phone, userId: r.userId, siteId, kind: "trial_nudge", template: template.name, body: null, result, mock: cfg.mode === "mock" });
    }
    return sent;
  } catch (err) {
    console.error("[whatsapp] trial nudge failed", { siteId, error: err instanceof Error ? err.message : "error" });
    return 0;
  }
}

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureSubscriptionDisabled } from "@/lib/billing/paystackBilling.server";

export async function processSubscriptionCancellation(db: SupabaseClient, code: string): Promise<boolean> {
  const lease = randomUUID();
  const now = new Date();
  const { data: claimed, error } = await db.from("subscription_cancellations")
    .update({ lease_id: lease, next_attempt_at: new Date(now.getTime() + 60_000).toISOString() })
    .eq("subscription_code", code).is("completed_at", null).lte("next_attempt_at", now.toISOString())
    .select("email_token").maybeSingle();
  if (error) {
    console.error("[billing] cancellation claim failed", error.code);
    return false;
  }
  if (!claimed) {
    const existing = await db.from("subscription_cancellations").select("completed_at").eq("subscription_code", code).maybeSingle();
    return !!existing.data?.completed_at;
  }
  try {
    if (!claimed.email_token) throw new Error("Missing cancellation credentials");
    await ensureSubscriptionDisabled(code, claimed.email_token as string);
    const result = await db.rpc("finish_subscription_cancellation", { p_code: code, p_lease: lease });
    if (result.error) throw result.error;
    return result.data === true;
  } catch (error) {
    console.error("[billing] subscription cancellation will retry", error instanceof Error ? error.message : "checkpoint failed");
    return false;
  }
}

export async function retrySubscriptionCancellations(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.from("subscription_cancellations").select("subscription_code")
    .is("completed_at", null).lte("next_attempt_at", new Date().toISOString()).order("next_attempt_at").limit(10);
  if (error) {
    console.error("[billing] cancellation queue read failed", error.code);
    return 0;
  }
  const results = await Promise.all((data ?? []).map((row) => processSubscriptionCancellation(db, row.subscription_code)));
  return results.filter(Boolean).length;
}

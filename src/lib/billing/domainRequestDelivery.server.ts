import type { SupabaseClient } from "@supabase/supabase-js";
import { sendSalesEmail } from "@/lib/billing/email.server";

async function notifySales(db: SupabaseClient, id: string): Promise<void> {
  const now = Date.now();
  const claim = await db.from("domain_requests").update({ sales_notify_after: new Date(now + 15 * 60_000).toISOString() })
    .eq("id", id).eq("status", "requested").is("sales_notified_at", null).lte("sales_notify_after", new Date(now).toISOString())
    .select("desired_name, site_id, requested_by").maybeSingle();
  if (claim.error) console.error("[billing] domain notification claim failed", claim.error.code);
  if (!claim.data) return;
  const { desired_name: domain, site_id: siteId, requested_by: requester } = claim.data;
  const sent = await sendSalesEmail(`Domain add-on request: ${domain}`, `Site: ${siteId}\nRequested by: ${requester ?? "unknown"}\nDomain: ${domain}`);
  if (!sent) return;
  const saved = await db.from("domain_requests").update({ sales_notified_at: new Date().toISOString() })
    .eq("id", id).is("sales_notified_at", null);
  if (saved.error) console.error("[billing] could not confirm domain notification", saved.error.code);
}

export async function deliverDomainRequests(db: SupabaseClient): Promise<void> {
  const due = await db.from("domain_requests").select("id").eq("status", "requested").is("sales_notified_at", null)
    .lte("sales_notify_after", new Date().toISOString()).order("sales_notify_after").limit(10);
  if (due.error) console.error("[billing] domain notification queue read failed", due.error.code);
  await Promise.all((due.data ?? []).map((row) => notifySales(db, row.id)));
}

export async function deliverOneDomainRequest(db: SupabaseClient, id: string): Promise<void> {
  await notifySales(db, id);
}

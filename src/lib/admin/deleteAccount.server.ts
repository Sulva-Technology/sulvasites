// Super-admin account deletion: preview what happens, then cancel billing, suspend sole-owned sites
// and delete the login. Site content is kept (a super admin can republish or hand it over). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "node:crypto";

import { executeAccountDeletion, planAccountDeletion, type AccountSite, type DeleteOutcome, type DeletionPlan } from "@/lib/admin/accountDeletion";
import { ensureSubscriptionDisabled } from "@/lib/billing/paystackBilling.server";
import { isSubStatus } from "@/lib/billing/subscriptionState";
import { findUserByEmail } from "@/lib/supabase/requireSiteRole.server";

export type AccountPreview = DeletionPlan & {
  user: { id: string; email: string; createdAt: string | null; lastSignInAt: string | null };
};

type PreviewForSigning = DeletionPlan & { user: Pick<AccountPreview["user"], "email" | "id"> };

export function signDeletionPreview(preview: PreviewForSigning, requesterId: string, expiresAt = Date.now() + 10 * 60_000): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing account deletion signing key.");
  const sites = [...preview.sites].sort((left, right) => left.siteId.localeCompare(right.siteId));
  const digest = createHmac("sha256", key)
    .update(JSON.stringify(["delete-account", expiresAt, requesterId, preview.user.id, preview.user.email, preview.blockers, sites]))
    .digest("hex");
  return `${expiresAt}.${digest}`;
}

function matchesDeletionPreview(token: string, preview: PreviewForSigning, requesterId: string): boolean {
  if (!/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const expiresAt = Number(token.split(".")[0]);
  if (expiresAt <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(signDeletionPreview(preview, requesterId, expiresAt)));
}

export async function previewAccountDeletion(db: SupabaseClient, rawEmail: string, requesterId: string): Promise<AccountPreview | null> {
  const found = await findUserByEmail(rawEmail);
  if (!found) return null;
  const userId = found.userId;

  const [authUser, admin, members] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from("admin_users").select("user_id").eq("user_id", userId).maybeSingle(),
    db.from("site_members").select("site_id, role").eq("user_id", userId),
  ]);
  if (authUser.error || !authUser.data.user) throw new Error("Could not verify the account.");
  if (admin.error) throw new Error(admin.error.message);
  if (members.error) throw new Error(members.error.message);

  const roleBy = new Map((members.data ?? []).map((m) => [m.site_id as string, m.role as "owner" | "staff"]));
  const ids = [...roleBy.keys()];
  let sites: AccountSite[] = [];
  if (ids.length) {
    const [siteRows, profiles, subs, owners] = await Promise.all([
      db.from("sites").select("id, slug, status").in("id", ids),
      db.from("business_profiles").select("site_id, business_name").in("site_id", ids),
      db.from("site_subscriptions").select("site_id, status, paystack_subscription_code").in("site_id", ids),
      db.from("site_members").select("site_id").in("site_id", ids).eq("role", "owner").neq("user_id", userId),
    ]);
    if (siteRows.error) throw new Error(siteRows.error.message);
    if (owners.error) throw new Error(owners.error.message);
    if (subs.error) throw new Error(subs.error.message);
    if (profiles.error) throw new Error(profiles.error.message);
    if (siteRows.data?.length !== ids.length) throw new Error("Could not verify every site in the account.");
    const nameBy = new Map((profiles.data ?? []).map((p) => [p.site_id as string, (p.business_name as string | null) ?? null]));
    const subBy = new Map((subs.data ?? []).map((s) => [s.site_id as string, s]));
    const otherOwners = new Map<string, number>();
    for (const o of owners.data ?? []) otherOwners.set(o.site_id as string, (otherOwners.get(o.site_id as string) ?? 0) + 1);
    sites = (siteRows.data ?? []).map((s) => {
      const sub = subBy.get(s.id as string);
      return {
        siteId: s.id as string,
        slug: s.slug as string,
        businessName: nameBy.get(s.id as string) ?? null,
        role: roleBy.get(s.id as string) ?? "staff",
        siteStatus: (s.status as string) ?? "draft",
        subStatus: isSubStatus(sub?.status) ? sub.status : null,
        subscriptionCode: (sub?.paystack_subscription_code as string | null) ?? null,
        otherOwners: otherOwners.get(s.id as string) ?? 0,
      };
    });
  }

  const plan = planAccountDeletion({ targetUserId: userId, requesterId, isAdmin: !!admin.data, sites });
  const u = authUser.data.user;
  return {
    ...plan,
    user: { id: userId, email: u?.email ?? found.email, createdAt: u?.created_at ?? null, lastSignInAt: u?.last_sign_in_at ?? null },
  };
}

/**
 * Runs a fresh preview, then: (1) disables every renewing Paystack subscription on sole-owned sites —
 * any failure stops here with nothing else changed; (2) suspends those sites and archives their billing;
 * (3) deletes the login (memberships and WhatsApp links cascade; billing rows keep the site, owner nulled).
 */
export async function deleteAccount(db: SupabaseClient, rawEmail: string, requesterId: string, token: string): Promise<DeleteOutcome> {
  return executeAccountDeletion({
    read: () => previewAccountDeletion(db, rawEmail, requesterId),
    approve: (preview) => matchesDeletionPreview(token, preview, requesterId),
    async disable(site) {
      const { data: secret, error } = await db.from("billing_secrets").select("email_token").eq("site_id", site.siteId).maybeSingle();
      if (error || !secret?.email_token) return "no-token";
      try {
        await ensureSubscriptionDisabled(site.subscriptionCode!, secret.email_token as string);
        return "ok";
      } catch {
        return "provider-error";
      }
    },
    async checkpoint(site) {
      const result = await db.from("site_subscriptions").update({ paystack_subscription_code: null })
        .eq("site_id", site.siteId).eq("paystack_subscription_code", site.subscriptionCode).select("site_id").single();
      return !result.error;
    },
    async suspend(site) {
      const result = await db.from("sites").update({ status: "suspended" }).eq("id", site.siteId)
        .eq("status", site.siteStatus).select("id").single();
      return !result.error;
    },
    async archive(site) {
      const query = db.from("site_subscriptions").update({ status: "archived", suspended_by_billing: false })
        .eq("site_id", site.siteId).eq("status", site.subStatus);
      const expectedCode = site.cancelPaystack ? null : site.subscriptionCode;
      const result = await (expectedCode === null ? query.is("paystack_subscription_code", null)
        : query.eq("paystack_subscription_code", expectedCode)).select("site_id").single();
      return !result.error;
    },
    async deleteLogin(userId) {
      const { error } = await db.auth.admin.deleteUser(userId);
      if (!error) console.info("[admin] account deleted", { userId, by: requesterId });
      return !error;
    },
  });
}

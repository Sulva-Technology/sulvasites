// What deleting an owner account does to each of their sites. Pure: relative imports only (Node test runner).
import type { SubStatus } from "../billing/subscriptionState.ts";

export type AccountSite = {
  siteId: string;
  slug: string;
  businessName: string | null;
  role: "owner" | "staff";
  /** sites.status: "published" | "draft" | "suspended". */
  siteStatus: string;
  /** null when the site has no subscription row (legacy / manual). */
  subStatus: SubStatus | null;
  subscriptionCode: string | null;
  /** Other owners of the site (not counting the account being deleted). */
  otherOwners: number;
};

export type SitePlan = AccountSite & {
  /** suspend: unpublish + archive billing (data kept). keep: someone else owns it, only this login loses access. */
  action: "suspend" | "keep";
  /** Disable the Paystack subscription before deleting, so the card is never charged again. */
  cancelPaystack: boolean;
  note: string;
};

export type DeletionPlan = { blockers: string[]; sites: SitePlan[] };

type DeletionTarget = DeletionPlan & { user: { id: string; email: string } };
type DeletionFailure = { ok: false; status: number; error: string };
export type DeleteOutcome =
  | { ok: true; email: string; suspended: string[]; cancelled: string[]; warnings: string[] }
  | DeletionFailure;

type DeletionSteps = {
  read(): Promise<DeletionTarget | null>;
  approve(target: DeletionTarget): boolean;
  disable(site: SitePlan): Promise<"ok" | "no-token" | "provider-error">;
  checkpoint(site: SitePlan): Promise<boolean>;
  suspend(site: SitePlan): Promise<boolean>;
  archive(site: SitePlan): Promise<boolean>;
  deleteLogin(userId: string): Promise<boolean>;
};

export async function executeAccountDeletion(steps: DeletionSteps): Promise<DeleteOutcome> {
  const preview = await steps.read();
  if (!preview) return { ok: false, status: 404, error: "No account with that email." };
  if (preview.blockers.length) return { ok: false, status: 409, error: preview.blockers.join(" ") };
  if (!steps.approve(preview)) {
    return { ok: false, status: 409, error: "The preview changed or expired. Find the account again and review before deleting." };
  }

  const sites = preview.sites.filter((site) => site.action === "suspend");
  const label = (site: SitePlan) => site.businessName || site.slug;
  const cancelled: string[] = [];
  const suspended: string[] = [];
  for (const site of sites.filter((entry) => entry.cancelPaystack && entry.subscriptionCode)) {
    const disabled = await steps.disable(site);
    const already = cancelled.length ? ` Already cancelled: ${cancelled.join(", ")}.` : "";
    if (disabled === "no-token") return { ok: false, status: 500, error: `Could not cancel ${label(site)}'s subscription (missing token). Reconcile it before trying again.${already}` };
    if (disabled === "provider-error") return { ok: false, status: 502, error: `Could not confirm cancellation of ${label(site)}'s subscription. The login was kept.${already}` };
    if (!await steps.checkpoint(site)) return { ok: false, status: 500, error: `Paystack cancelled ${label(site)}'s subscription but the local checkpoint failed. The login was kept. Review and try again.` };
    cancelled.push(label(site));
  }
  for (const site of sites) {
    if (site.siteStatus === "published" && !await steps.suspend(site)) {
      return { ok: false, status: 500, error: `${label(site)} could not be unpublished. The login was kept. Review the account again.` };
    }
    if (site.subStatus && !await steps.archive(site)) {
      return { ok: false, status: 500, error: `${label(site)} billing could not be archived. The login was kept. Review the account again.` };
    }
    suspended.push(label(site));
  }
  if (!await steps.deleteLogin(preview.user.id)) {
    return { ok: false, status: 500, error: "Sites were suspended but the login was not deleted. Review the account again." };
  }
  return { ok: true, email: preview.user.email, suspended, cancelled, warnings: [] };
}

/** A stored Paystack subscription that can still renew (cancelling ones are already disabled). */
function canRenew(s: AccountSite): boolean {
  return !!s.subscriptionCode && s.subStatus !== "cancelling" && s.subStatus !== "archived";
}

export function planAccountDeletion(input: {
  targetUserId: string;
  requesterId: string;
  isAdmin: boolean;
  sites: AccountSite[];
}): DeletionPlan {
  const blockers: string[] = [];
  if (input.targetUserId === input.requesterId) blockers.push("You can't delete your own account.");
  if (input.isAdmin) blockers.push("This account is a Sulvatech admin. Remove its admin access first.");

  const sites = input.sites.map((s): SitePlan => {
    if (s.role === "staff") {
      return { ...s, action: "keep", cancelPaystack: false, note: "Staff access removed." };
    }
    if (s.otherOwners > 0) {
      return {
        ...s,
        action: "keep",
        cancelPaystack: false,
        note: canRenew(s)
          ? "Another owner keeps this site. Its Paystack subscription stays on; ask them to update the card."
          : "Another owner keeps this site.",
      };
    }
    const parts = [s.siteStatus === "published" ? "Unpublished" : "Stays offline", "billing archived", "content kept"];
    if (canRenew(s)) parts.unshift("Paystack subscription cancelled");
    return { ...s, action: "suspend", cancelPaystack: canRenew(s), note: `${parts.join(", ")}.` };
  });

  return { blockers, sites };
}

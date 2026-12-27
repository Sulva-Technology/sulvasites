// Plan/billing gates for public and owner routes. Pure: relative imports only.
import type { CheckoutMode } from "../shop/checkoutMode.ts";
import { featuresForSite, planFeatures } from "./planFeatures.ts";
import { isTier } from "../marketing/pricing.ts";
import { isLive, type SubSnapshot } from "./subscriptionState.ts";

/** Why a shop order must be refused, or null to allow it. `null` sub = no plan limits. */
export function shopGateMessage(sub: SubSnapshot | null, kind: "card" | "whatsapp", now: number): string | null {
  if (!sub) return null;
  if (!isLive(sub, now)) return "This shop isn't taking orders right now.";
  if (sub.status === "manual") return null;
  const f = featuresForSite(sub);
  if (kind === "card" && f && !f.cardCheckout) return "This shop takes orders on WhatsApp. Use the WhatsApp button to order.";
  if (kind === "card" && sub.status === "trialing") {
    return "Card payments start once this shop's plan is active. Please order on WhatsApp.";
  }
  return null;
}

/** Contact forms and other visitor actions on a paused site. */
export function siteGateMessage(sub: SubSnapshot | null, now: number): string | null {
  if (!sub || isLive(sub, now)) return null;
  return "This site isn't accepting messages right now.";
}

export function staffGateMessage(sub: SubSnapshot | null, currentStaff: number): string | null {
  const f = featuresForSite(sub);
  if (!f || currentStaff < f.staffSeats) return null;
  return f.staffSeats === 0
    ? "Your plan doesn't include staff seats. Upgrade to Business to add staff."
    : `Your plan includes ${f.staffSeats} staff seats. Upgrade to add more.`;
}

/** How a shop takes orders under its plan: WhatsApp only below Commerce and during any trial, whatever the owner saved. */
export function planCheckoutMode(
  mode: CheckoutMode,
  billing: { status: string | null; tier: string | null },
): CheckoutMode {
  if (!billing.status || billing.status === "manual") return mode;
  if (billing.status === "trialing") return "whatsapp";
  return isTier(billing.tier) && planFeatures(billing.tier).cardCheckout ? mode : "whatsapp";
}

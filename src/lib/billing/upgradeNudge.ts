// The small "upgrade" hint shown when a site reaches what its plan includes. Pure: relative imports only.
import { PLAN_INFO, isTier, type Tier } from "../marketing/pricing.ts";
import { planFeatures, type SubLike } from "./planFeatures.ts";

export type NudgeReason = "ai" | "domain" | "shop";

/** The next tier up that includes what `reason` needs, or null when the site already has the top of it. */
function nextTierFor(tier: Tier, reason: NudgeReason): Tier | null {
  if (reason === "shop") return planFeatures(tier).cardCheckout ? null : "commerce";
  if (reason === "domain") return planFeatures(tier).customDomain ? null : "business";
  if (tier === "starter") return "business";
  if (tier === "business") return "commerce";
  return null;
}

/**
 * One line telling the owner which plan includes what they hit, or null (top tier, no plan limits,
 * an admin-managed site, or an unknown tier). Never shown to staff: callers only render it for owners.
 */
export function upgradeNudge(sub: SubLike, reason: NudgeReason): string | null {
  if (!sub || sub.status === "manual" || !isTier(sub.tier)) return null;
  const next = nextTierFor(sub.tier, reason);
  if (!next) return null;
  const name = PLAN_INFO[next].name;
  if (reason === "shop") return `Your shop takes orders on WhatsApp. Card payments come with ${name}.`;
  if (reason === "domain") return `Your own domain comes with ${name}.`;
  return `${name} gives you ${planFeatures(next).aiMonthly} AI edits a month.`;
}

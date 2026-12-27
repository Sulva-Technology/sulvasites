// What each plan includes. Pure: relative imports only.
import { isTier, type Tier } from "../marketing/pricing.ts";

export type PlanFeatures = {
  badge: boolean;
  customDomain: boolean;
  businessData: boolean;
  insights: boolean;
  aiMonthly: number;
  staffSeats: number;
  /** Every plan has a shop that takes orders on WhatsApp; this adds Paystack card checkout. */
  cardCheckout: boolean;
  /** WhatsApp enquiry/booking alerts per site per calendar month (paid Meta templates). */
  waAlertsMonthly: number;
};

// aiMonthly and waAlertsMonthly are set so every tier keeps a 70% gross margin at its founding price,
// billed monthly or yearly, when both are used in full (src/lib/billing/unitEconomics.ts,
// docs/pricing-economics.md; tests/unitEconomics.test.mjs fails otherwise). WhatsApp messages cost about
// ₦11 each and Ask AI edits about ₦27-35 (tokens plus WhatsApp replies), so raise them only with the economics.
const FEATURES: Record<Tier, PlanFeatures> = {
  starter: { badge: true, customDomain: false, businessData: false, insights: false, aiMonthly: 15, staffSeats: 0, cardCheckout: false, waAlertsMonthly: 15 },
  business: { badge: false, customDomain: true, businessData: true, insights: true, aiMonthly: 25, staffSeats: 2, cardCheckout: false, waAlertsMonthly: 40 },
  commerce: { badge: false, customDomain: true, businessData: true, insights: true, aiMonthly: 40, staffSeats: 5, cardCheckout: true, waAlertsMonthly: 50 },
};

export function planFeatures(tier: Tier): PlanFeatures {
  return { ...FEATURES[tier] };
}

export type SubLike = { status: string; tier: string } | null | undefined;

/**
 * The features a site may use, or null when it has no plan limits
 * (no subscription row, an admin-managed `manual` site, or an unknown tier).
 */
export function featuresForSite(sub: SubLike): PlanFeatures | null {
  if (!sub || sub.status === "manual" || !isTier(sub.tier)) return null;
  const f = planFeatures(sub.tier);
  return sub.status === "trialing" ? { ...f, badge: true } : f;
}

/** Starter sites whose subscription started before this moment keep the insights they already had. */
export const INSIGHTS_KEPT_BEFORE = "2026-12-28T00:00:00+01:00";

/** Whether the site's plan shows visitor insights. Must match public.insights_included() (migration 046). */
export function insightsIncluded(sub: (NonNullable<SubLike> & { created_at: string }) | null): boolean {
  const f = featuresForSite(sub);
  if (!sub || !f || f.insights) return true;
  return Date.parse(sub.created_at) < Date.parse(INSIGHTS_KEPT_BEFORE);
}

/** Monthly Ask AI allowance: admins keep `fallback` (null = unlimited); plan sites use their tier. */
export function effectiveAiLimit(role: string, sub: SubLike, fallback: number | null): number | null {
  if (role === "admin") return fallback;
  const f = featuresForSite(sub);
  return f ? f.aiMonthly : fallback;
}

export type CompareRow = { label: string; value: (f: PlanFeatures) => string | boolean };

export const COMPARE_ROWS: CompareRow[] = [
  { label: "All 24 templates, pages and a blog", value: () => true },
  { label: "Contact form inbox with email alerts", value: () => true },
  { label: `Free yourname.${(process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || "sulvasites.com").trim().toLowerCase()} address`, value: () => true },
  { label: "Connect a domain you own", value: (f) => f.customDomain },
  { label: "No “Built with Sulva Sites” badge", value: (f) => !f.badge },
  { label: "Visitor insights: visits, top pages and where people come from", value: (f) => f.insights },
  { label: "Ask AI edits per month", value: (f) => String(f.aiMonthly) },
  { label: "Staff seats", value: (f) => (f.staffSeats > 0 ? String(f.staffSeats) : false) },
  { label: "Online shop or food ordering with WhatsApp orders", value: () => true },
  { label: "Card payments in your shop (Paystack)", value: (f) => f.cardCheckout },
];

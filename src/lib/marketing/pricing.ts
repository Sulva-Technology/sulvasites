// Single source of truth for Sulva Sites plans and prices (naira). Pure: relative imports only.

export type Tier = "starter" | "business" | "commerce";
export type Interval = "monthly" | "annually";

export const TIERS: readonly Tier[] = ["starter", "business", "commerce"];
/** Plans new customers can pick. */
export const OFFERED_TIERS: readonly Tier[] = ["starter", "business", "commerce"];
export const INTERVALS: readonly Interval[] = ["monthly", "annually"];
export const TRIAL_DAYS = 7;

/** Founding pricing ends at the end of this day, Lagos time (launch date + 6 months). */
export const PROMO_ENDS_AT = "2027-04-08T23:59:59+01:00";

/**
 * Price books. Version 2 (December 2026) is what new customers get. Version 1 is the launch pricing
 * before it: everyone who subscribed on a v1 launch plan keeps it for life, so its prices never change.
 * Each version has its own plan ids and Paystack plans; existing billing_plans rows are never edited.
 */
export type PriceVersion = 1 | 2;
export const PRICE_VERSION: PriceVersion = 2;

export type PlanInfo = {
  name: string;
  blurb: string;
  /** Who the plan is for, in the owner's words. */
  forWho: string;
  /** Founding price: paid while the promo runs, kept for life. */
  foundingMonthly: number;
  /** The real price after the promo. */
  standardMonthly: number;
  /** Done-for-you setup at founding price; double after the promo. */
  foundingSetup: number;
};

export const PLAN_INFO: Record<Tier, PlanInfo> = {
  starter: {
    name: "Starter",
    blurb: "A beautiful site with a blog, a contact inbox and a shop that takes WhatsApp orders.",
    forWho: "For a business that just needs to be found online.",
    foundingMonthly: 3_500,
    standardMonthly: 5_000,
    foundingSetup: 25_000,
  },
  business: {
    name: "Business",
    blurb: "Your own domain, visitor insights, staff logins and no Sulva Sites badge.",
    forWho: "For a business that wants to look established.",
    foundingMonthly: 7_500,
    standardMonthly: 10_000,
    foundingSetup: 50_000,
  },
  commerce: {
    name: "Commerce",
    blurb: "Take card payments with Paystack as well as WhatsApp orders.",
    forWho: "For a business that sells online.",
    foundingMonthly: 12_500,
    standardMonthly: 18_000,
    foundingSetup: 75_000,
  },
};

/** Version 1 standard prices; its launch price was a third of these, rounded up to ₦500. */
const V1_STANDARD: Record<Tier, number> = { starter: 10_000, business: 20_000, commerce: 35_000 };

/** We buy and manage the domain. Cost-based, never discounted (see docs/pricing-economics.md). */
export const DOMAIN_ADDONS = [
  { tld: ".com", yearly: 25_000 },
  { tld: ".com.ng", yearly: 15_000 },
] as const;

export function isTier(v: unknown): v is Tier {
  return typeof v === "string" && (TIERS as readonly string[]).includes(v);
}

export function isOfferedTier(v: unknown): v is Tier {
  return typeof v === "string" && (OFFERED_TIERS as readonly string[]).includes(v);
}

export function isInterval(v: unknown): v is Interval {
  return typeof v === "string" && (INTERVALS as readonly string[]).includes(v);
}

export function isPromoActive(now: Date = new Date()): boolean {
  return now.getTime() <= Date.parse(PROMO_ENDS_AT);
}

/** Version 1 launch price: a third of its standard price, rounded up to the nearest ₦500. */
export function launchMonthly(standardMonthly: number): number {
  return Math.ceil(standardMonthly / 3 / 500) * 500;
}

/** Monthly price. `launch` means the founding price (v2) or the launch price (v1). */
export function monthlyPrice(tier: Tier, launch: boolean, version: PriceVersion = PRICE_VERSION): number {
  if (version === 1) return launch ? launchMonthly(V1_STANDARD[tier]) : V1_STANDARD[tier];
  return launch ? PLAN_INFO[tier].foundingMonthly : PLAN_INFO[tier].standardMonthly;
}

/** Annual = 10 × monthly (two months free). */
export function intervalPrice(tier: Tier, interval: Interval, launch: boolean, version: PriceVersion = PRICE_VERSION): number {
  const m = monthlyPrice(tier, launch, version);
  return interval === "annually" ? m * 10 : m;
}

/** One-time setup fee, done-for-you only: founding price during the promo, double after. */
export function setupFee(tier: Tier, launch: boolean): number {
  const founding = PLAN_INFO[tier].foundingSetup;
  return launch ? founding : founding * 2;
}

/** v1: "business-monthly-launch" / "business-monthly-standard". v2: "business-monthly-founding-v2" / "business-monthly-standard-v2". */
export function planId(tier: Tier, interval: Interval, launch: boolean, version: PriceVersion = PRICE_VERSION): string {
  if (version === 1) return `${tier}-${interval}-${launch ? "launch" : "standard"}`;
  return `${tier}-${interval}-${launch ? "founding" : "standard"}-v${version}`;
}

export type ParsedPlanId = { tier: Tier; interval: Interval; launch: boolean; version: PriceVersion };

export function parsePlanId(id: unknown): ParsedPlanId | null {
  if (typeof id !== "string") return null;
  const parts = id.split("-");
  if (parts.length === 3) {
    const [tier, interval, kind] = parts;
    if (!isTier(tier) || !isInterval(interval) || (kind !== "launch" && kind !== "standard")) return null;
    return { tier, interval, launch: kind === "launch", version: 1 };
  }
  if (parts.length === 4) {
    const [tier, interval, kind, v] = parts;
    if (!isTier(tier) || !isInterval(interval) || (kind !== "founding" && kind !== "standard") || v !== "v2") return null;
    return { tier, interval, launch: kind === "founding", version: 2 };
  }
  return null;
}

export type PriceBook = { launch: boolean; version: PriceVersion };

/**
 * Which prices a site's checkout uses. Founding (v2) and launch (v1) subscribers keep their prices for
 * life, on any tier they move to; everyone else gets today's offer.
 */
export function priceBookFor(currentPlanId: string | null | undefined, now: Date = new Date()): PriceBook {
  const current = parsePlanId(currentPlanId);
  if (current?.launch) return { launch: true, version: current.version };
  return { launch: isPromoActive(now), version: PRICE_VERSION };
}

export type OfferedPlan = { id: string; tier: Tier; interval: Interval; launch: boolean; price: number; standardPrice: number };

/**
 * The plans a subscription can pick (founding prices while the promo runs). `book` gives a site its
 * kept prices (see priceBookFor). The struck-through `standardPrice` is always today's real price.
 * `keep` adds a site's current tier if it is ever no longer offered.
 */
export function offeredPlans(now: Date = new Date(), keep?: string | null, book?: PriceBook): OfferedPlan[] {
  const b = book ?? { launch: isPromoActive(now), version: PRICE_VERSION };
  const out: OfferedPlan[] = [];
  const tiers = TIERS.filter((t) => isOfferedTier(t) || t === keep);
  for (const tier of tiers) {
    for (const interval of INTERVALS) {
      out.push({
        id: planId(tier, interval, b.launch, b.version),
        tier,
        interval,
        launch: b.launch,
        price: intervalPrice(tier, interval, b.launch, b.version),
        standardPrice: intervalPrice(tier, interval, false),
      });
    }
  }
  return out;
}

export function monthlyEquivalentKobo(priceKobo: number, interval: Interval): number {
  return interval === "annually" ? Math.round(priceKobo / 12) : priceKobo;
}

export function formatNaira(n: number): string {
  const whole = Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${whole}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "8 Apr 2027" — the promo end date in Lagos time (UTC+1, no DST). */
export function promoEndLabel(): string {
  const d = new Date(Date.parse(PROMO_ENDS_AT) + 60 * 60 * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

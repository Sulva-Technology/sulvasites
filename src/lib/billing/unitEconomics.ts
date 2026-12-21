// What one paying customer costs us per month, per tier, at full use of its allowances. The single
// source for docs/pricing-economics.md (scripts/pricing-economics.mjs writes it) and for the price
// floor test. Every input is dated and sourced in the doc. Pure: relative imports only.
import type { Interval, Tier } from "../marketing/pricing.ts";

/** Naira per US dollar used for costing: above the street rate, to cover bank card FX fees. */
export const NGN_PER_USD = 1600;

/** Minimum gross margin every tier keeps at full use. */
export const MIN_MARGIN = 0.7;

export const UNIT = {
  /** Meta utility template (and, since 1 Oct 2026, service reply) price for Nigeria, USD per message. */
  waMessageUsd: 0.0067,
  /** openai/gpt-oss-120b pinned to Cerebras on OpenRouter, USD per million tokens. */
  aiInputUsdPerM: 0.35,
  aiOutputUsdPerM: 0.75,
  /** Paystack local card fee: 1.5% + ₦100 (₦100 waived under ₦2,500), capped at ₦2,000. */
  paystackRate: 0.015,
  paystackFlat: 100,
  paystackFlatWaivedUnder: 2500,
  paystackCap: 2000,
  /** Resend Pro: $20 for 50,000 emails. */
  emailUsd: 20 / 50_000,
} as const;

/** One AI site build or rebuild (measured: ~17.5k prompt tokens before repairs; repairs and output added). */
export const BUILD_TOKENS = { input: 25_000, output: 16_000 } as const;

export type Usage = {
  /** Input/output tokens of one Ask AI edit (2–3 tool-calling steps; the shop and site context resent each step). */
  editInput: number;
  editOutput: number;
  /** Paid WhatsApp bot replies per Ask AI edit, on average (half of edits over WhatsApp, two replies each). */
  waRepliesPerEdit: number;
  /** AI site rebuilds per month. */
  rebuilds: number;
  /** Emails per month (contact alerts, order emails, billing). */
  emails: number;
  /** Hosting, storage and bandwidth beyond the plans' included quotas, naira. */
  hostingNgn: number;
};

export const USAGE: Record<Tier, Usage> = {
  starter: { editInput: 22_000, editOutput: 3_000, waRepliesPerEdit: 1, rebuilds: 1, emails: 100, hostingNgn: 150 },
  business: { editInput: 30_000, editOutput: 3_000, waRepliesPerEdit: 1, rebuilds: 1, emails: 300, hostingNgn: 250 },
  commerce: { editInput: 37_000, editOutput: 3_000, waRepliesPerEdit: 1, rebuilds: 1, emails: 600, hostingNgn: 500 },
};

const usd = (n: number) => n * NGN_PER_USD;
const tokens = (input: number, output: number) => usd((input * UNIT.aiInputUsdPerM + output * UNIT.aiOutputUsdPerM) / 1_000_000);

export function waMessageNgn(): number {
  return usd(UNIT.waMessageUsd);
}

export function paystackFee(chargeNgn: number): number {
  const flat = chargeNgn < UNIT.paystackFlatWaivedUnder ? 0 : UNIT.paystackFlat;
  return Math.min(UNIT.paystackCap, chargeNgn * UNIT.paystackRate + flat);
}

export function editCostNgn(tier: Tier): number {
  const u = USAGE[tier];
  return tokens(u.editInput, u.editOutput) + u.waRepliesPerEdit * waMessageNgn();
}

export type CostLine = { label: string; ngn: number };

/** What a customer pays per month: a yearly plan is 10 × monthly spread over 12 months. */
export function revenuePerMonth(monthlyPriceNgn: number, interval: Interval = "monthly"): number {
  return interval === "annually" ? (monthlyPriceNgn * 10) / 12 : monthlyPriceNgn;
}

/**
 * Monthly cost of one customer on `tier` at `monthlyPriceNgn` (billed monthly or yearly) using every
 * allowance in full. A yearly plan pays one Paystack fee a year, spread over 12 months.
 */
export function customerCost(
  tier: Tier,
  monthlyPriceNgn: number,
  allowance: { aiMonthly: number; waAlertsMonthly: number },
  interval: Interval = "monthly",
): { total: number; lines: CostLine[] } {
  const u = USAGE[tier];
  const fee = interval === "annually" ? paystackFee(monthlyPriceNgn * 10) / 12 : paystackFee(monthlyPriceNgn);
  const lines: CostLine[] = [
    { label: `Ask AI: ${allowance.aiMonthly} edits (tokens + WhatsApp replies)`, ngn: allowance.aiMonthly * editCostNgn(tier) },
    { label: `WhatsApp alerts: ${allowance.waAlertsMonthly}`, ngn: allowance.waAlertsMonthly * waMessageNgn() },
    { label: interval === "annually" ? "Paystack fee (one a year, per month)" : "Paystack fee", ngn: fee },
    { label: `AI rebuilds: ${u.rebuilds}`, ngn: u.rebuilds * tokens(BUILD_TOKENS.input, BUILD_TOKENS.output) },
    { label: `Email: ${u.emails}`, ngn: usd(u.emails * UNIT.emailUsd) },
    { label: "Hosting, storage, bandwidth", ngn: u.hostingNgn },
  ];
  return { total: lines.reduce((n, l) => n + l.ngn, 0), lines };
}

/** The lowest monthly price that keeps MIN_MARGIN at full use. */
export function priceFloor(costNgn: number): number {
  return costNgn / (1 - MIN_MARGIN);
}

/** Fixed monthly costs, whatever the number of customers. */
export const FIXED_MONTHLY: CostLine[] = [
  { label: "Vercel Pro (1 seat, $20) + usage allowance ($20)", ngn: usd(40) },
  { label: "Supabase Pro ($25) + compute above the included credit ($10)", ngn: usd(35) },
  { label: "Resend Pro", ngn: usd(20) },
  { label: "Domains for the platform (about $15 a year)", ngn: usd(15 / 12) },
  { label: "Support allowance (owner's time: 15 hours at ₦10,000)", ngn: 150_000 },
];

export function fixedMonthly(): number {
  return FIXED_MONTHLY.reduce((n, l) => n + l.ngn, 0);
}

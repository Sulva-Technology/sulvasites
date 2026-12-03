// Free-trial abuse rules. Hard denials are rare; everything else only flags for admin review. Pure.
import { normalizeEmail } from "./identity.ts";
import { isUnpaid, type SubStatus } from "./subscriptionState.ts";

export type PriorSignals = {
  emailTrials: number;
  phoneTrials: number;
  deviceTrials: number;
  businessMatches: number;
  ipLastHour: number;
  ipLastDay: number;
};

export type GuardResult = { allow: true; flags: string[] } | { allow: false; status: number; error: string };

export const IP_HOURLY_LIMIT = 5;

export function evaluateTrialSignup(input: { email: string | null; disposable: boolean; prior: PriorSignals }): GuardResult {
  const { prior } = input;
  if (!input.email) return { allow: false, status: 400, error: "Enter a valid email address." };
  if (input.disposable) {
    return { allow: false, status: 400, error: "Please use a permanent email address, not a temporary inbox." };
  }
  if (prior.ipLastHour >= IP_HOURLY_LIMIT) {
    return { allow: false, status: 429, error: "Too many new sites from this network. Try again in an hour." };
  }
  if (prior.emailTrials > 0) {
    return { allow: false, status: 409, error: "This email has already used its free trial. Sign in to continue with your site." };
  }
  const flags: string[] = [];
  if (prior.phoneTrials > 0) flags.push("phone_reused");
  if (prior.deviceTrials > 0) flags.push("device_reused");
  if (prior.businessMatches > 0) flags.push("business_match");
  if (prior.ipLastDay > 0) flags.push("ip_repeat");
  return { allow: true, flags };
}

export type SiteStartDecision = { ok: true; trial: boolean; comped?: boolean } | { ok: false; error: string };

/** Sulvatech accounts that may build sites again and again, paid or not. Env adds more (comma-separated). */
const UNLIMITED_BUILDERS = ["ogunjobiniyiola906@gmail.com"];

/** True for an account exempt from the one-unpaid-site rule and the trial checks. Pass a normalised email. */
export function isUnlimitedBuilder(email: string | null, extra: string | undefined = undefined): boolean {
  if (!email) return false;
  const list = [...UNLIMITED_BUILDERS, ...(extra ?? "").split(",")].map((e) => normalizeEmail(e)).filter(Boolean);
  return list.includes(email);
}

/**
 * One unpaid site per account. Only an account's very first site (archived ones count) gets a trial.
 * Unlimited builders skip both: every site they start is comped (billing status "manual").
 */
export function canStartSite(owned: Array<{ status: SubStatus; businessName?: string | null }>, unlimited = false): SiteStartDecision {
  if (unlimited) return { ok: true, trial: false, comped: true };
  const blocking = owned.find((o) => isUnpaid(o.status));
  if (blocking) {
    return { ok: false, error: `Activate ${blocking.businessName || "your current site"} before adding another site.` };
  }
  return { ok: true, trial: owned.length === 0 };
}

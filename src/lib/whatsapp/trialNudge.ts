// Trial-ending WhatsApp nudge (day 5 of the 7-day trial) with a Paystack payment link. Pure.
import { oneLine, type TemplateMessage } from "./alerts.ts";

export const PAYSTACK_CHECKOUT_PREFIX = "https://checkout.paystack.com/";
/** Don't nudge a site twice within this window. */
export const NUDGE_DEDUPE_MS = 3 * 24 * 60 * 60_000;

/**
 * sulva_trial_ending: URL button 0 is https://checkout.paystack.com/{{1}} (the access code), so the
 * owner pays in one tap. sulva_trial_ending_dashboard: URL button 0 is <origin>/dashboard/{{1}}, used
 * when no checkout link could be made (plans not set up, Paystack down).
 */
export function buildTrialNudge(i: { businessName: string; daysLeft: number; checkoutUrl: string | null; siteId: string }): TemplateMessage {
  const days = Math.max(1, Math.round(i.daysLeft));
  const body = {
    type: "body" as const,
    parameters: [
      { type: "text" as const, text: oneLine(i.businessName, 80) || "your website" },
      { type: "text" as const, text: `${days} day${days === 1 ? "" : "s"}` },
    ],
  };
  const code = i.checkoutUrl?.startsWith(PAYSTACK_CHECKOUT_PREFIX) ? i.checkoutUrl.slice(PAYSTACK_CHECKOUT_PREFIX.length) : "";
  if (code && /^[A-Za-z0-9_-]{1,100}$/.test(code)) {
    return { name: "sulva_trial_ending", language: "en", components: [body, { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }] };
  }
  return {
    name: "sulva_trial_ending_dashboard",
    language: "en",
    components: [body, { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: `${i.siteId}/billing` }] }],
  };
}

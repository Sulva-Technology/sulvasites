// "Send to client": what an admin may send, and the email the client gets. Pure: relative imports only.
import { TRIAL_DAYS, PLAN_INFO, formatNaira, isOfferedTier, monthlyPrice, type Tier } from "../marketing/pricing.ts";
import { isValidEmail } from "../inbox/input.ts";
import { photosOnly } from "../media.ts";

/** How long a link works. */
export const HANDOVER_DAYS = 14;

/** trial: the free trial starts when the client accepts, then they pay online. managed: Sulvatech bills them. */
export type HandoverBilling = "trial" | "managed";
export type HandoverStatus = "waiting" | "accepted" | "cancelled";
export type HandoverInput = { email: string; tier: Tier; billing: HandoverBilling };

export function parseHandover(body: unknown): { ok: true; value: HandoverInput } | { ok: false; error: string } {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!isValidEmail(email)) return { ok: false, error: "Enter your client's email address." };
  if (b.billing !== "trial" && b.billing !== "managed") return { ok: false, error: "Choose how your client pays." };
  if (!isOfferedTier(b.tier)) return { ok: false, error: "Choose a plan." };
  return { ok: true, value: { email, tier: b.tier, billing: b.billing } };
}

/** What the client pays, in one or two sentences. */
export function offerText(tier: Tier, billing: HandoverBilling, promo: boolean): string {
  if (billing === "managed") return "Your plan is arranged with us directly, so there is nothing to pay online.";
  return `Your first ${TRIAL_DAYS} days are free and no card is needed. After that, the ${PLAN_INFO[tier].name} plan is ${formatNaira(monthlyPrice(tier, promo))} a month if you keep it.`;
}

/** "10 January 2027", Lagos time. */
export function dateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
}

/** The site's own main photo for the email: the home page banner, else its first gallery photo. */
export function sitePhoto(home: unknown): string | null {
  type Section = { type?: string; image?: { url?: unknown }; images?: Array<{ url: string }> } | null;
  const raw = (home as { sections?: unknown } | null)?.sections;
  const sections = Array.isArray(raw) ? (raw as Section[]) : [];
  const gallery = sections.find((x) => x?.type === "gallery" && Array.isArray(x.images));
  const photos = photosOnly([{ url: sections.find((x) => x?.type === "hero")?.image?.url }, ...(gallery?.images ?? [])] as Array<{ url: string }>);
  return photos.map((p) => p.url).find((url) => typeof url === "string" && url.startsWith("https://")) ?? null;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildHandoverEmail(i: {
  businessName: string; siteUrl: string; imageUrl: string; claimUrl: string; email: string; offer: string; expiresAt: string;
}): { subject: string; text: string; html: string } {
  const name = i.businessName.replace(/\s+/g, " ").trim() || "your business";
  const intro = `The website for ${name} is ready.`;
  const what = "Take control of it to edit your pages, change photos and answer enquiries from your phone.";
  const small = `This link is only for ${i.email} and works until ${dateLabel(i.expiresAt)}. If you weren't expecting it, you can ignore this email.`;
  const text = `${intro}\n\nHave a look: ${i.siteUrl}\n\n${what} ${i.offer}\n\nTake control: ${i.claimUrl}\n\n${small}\n\nSulva Sites\n`;
  const html =
    `<div style="max-width:560px;font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;color:#0a0f1f">` +
    `<h1 style="font-size:24px;line-height:1.2;margin:0 0 16px">${esc(intro)}</h1>` +
    `<a href="${esc(i.siteUrl)}"><img src="${esc(i.imageUrl)}" width="560" alt="${esc(name)}" style="display:block;width:100%;height:auto;border:0;border-radius:16px"></a>` +
    `<p>Have a look: <a href="${esc(i.siteUrl)}" style="color:#0a4fe0">${esc(i.siteUrl)}</a></p>` +
    `<p>${esc(what)}</p><p>${esc(i.offer)}</p>` +
    `<p style="margin:24px 0"><a href="${esc(i.claimUrl)}" style="display:inline-block;background:#0a4fe0;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Take control</a></p>` +
    `<p style="color:#667;font-size:13px">${esc(small)}</p><p style="color:#667;font-size:13px">Sulva Sites</p></div>`;
  return { subject: `The website for ${name} is ready`.slice(0, 200), text, html };
}

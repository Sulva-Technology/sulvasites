import { cache } from "react";

import { planCheckoutMode } from "@/lib/billing/gates";
import { loadSubscription } from "@/lib/billing/subscriptions.server";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";
import { getShopPaymentConfig } from "@/lib/shop/shopSecrets.server";
import { waLinkNumber } from "@/lib/whatsapp/phone";

import type { EventPay, SiteEvent } from "./core";
import { readSiteEvents } from "./read";

/** Once per request: the menu, the page and the sitemap all ask. */
export const loadSiteEvents = cache(async (siteId: string): Promise<SiteEvent[] | null> => {
  const db = requireServiceClient();
  return db ? readSiteEvents(db, siteId) : null;
});

/** How this site can take money for tickets: by card when its plan and Paystack allow it, else on WhatsApp when it has a number. */
export async function eventPayment(siteId: string, whatsapp: string | null | undefined): Promise<EventPay> {
  const onWhatsApp: EventPay = waLinkNumber(whatsapp ?? "") ? "whatsapp" : null;
  const db = requireServiceClient();
  if (!db) return null;
  try {
    const sub = await loadSubscription(db, siteId, { requireReadable: true });
    if (planCheckoutMode("card", { status: sub?.status ?? null, tier: sub?.tier ?? null }) === "whatsapp") return onWhatsApp;
    return (await getShopPaymentConfig(siteId)) ? "card" : onWhatsApp;
  } catch {
    return onWhatsApp;
  }
}

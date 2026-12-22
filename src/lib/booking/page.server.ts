import type { Metadata } from "next";

import { loadPublicSite, type PublicSiteContext, type SiteLookup } from "@/lib/publicSite.server";
import { requireServiceClient } from "@/lib/shop/serviceClient.server";

import { loadBookingConfig, type BookingConfig } from "./config.server";

export const BOOKING_NAV_KEY = "booking";

export type BookingPageContext = { ctx: PublicSiteContext; config: BookingConfig };

/** Null (=> 404) when the site doesn't take online bookings. */
export async function loadBookingPage(by: SiteLookup, value: string): Promise<BookingPageContext | null> {
  const ctx = await loadPublicSite(by, value);
  const db = requireServiceClient();
  if (!ctx || !db) return null;
  const config = await loadBookingConfig(db, ctx.siteData.site.id);
  return config ? { ctx, config } : null;
}

export function buildBookingMetadata({ ctx }: BookingPageContext): Metadata {
  return {
    title: `Book | ${ctx.siteData.profile.business_name}`,
    description: `Book online with ${ctx.siteData.profile.business_name}.`,
    alternates: ctx.canonicalHost ? { canonical: `https://${ctx.canonicalHost}/book` } : undefined,
  };
}

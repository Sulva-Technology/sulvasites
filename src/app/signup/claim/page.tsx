import type { Metadata } from "next";

import ClaimSite from "@/components/marketing/ClaimSite";

export const metadata: Metadata = { title: "Take control of your website | Sulva Sites", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function ClaimPage() {
  return <ClaimSite />;
}

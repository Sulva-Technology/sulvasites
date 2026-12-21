import type { Metadata } from "next";

import Faq from "@/components/marketing/Faq";
import JsonLd from "@/components/seo/JsonLd";
import MarketingShell from "@/components/marketing/MarketingShell";
import PricingTable from "@/components/marketing/PricingTable";
import { PRICING_FAQ } from "@/lib/marketing/content";
import { TRIAL_DAYS, formatNaira, isPromoActive, monthlyPrice, offeredPlans, promoEndLabel } from "@/lib/marketing/pricing";
import { breadcrumbJsonLd, faqJsonLd, pageMetadata, productJsonLd } from "@/lib/marketing/seo";

export const revalidate = 3600;

const from = formatNaira(monthlyPrice("starter", isPromoActive()));

export const metadata: Metadata = pageMetadata({
  path: "/pricing",
  title: `Pricing: Business Websites from ${from}/month | Sulva Sites`,
  shareTitle: `Business websites from ${from} a month`,
  description: `Starter, Business and Commerce plans in naira, from ${from} a month. ${TRIAL_DAYS} days free with no card, or let our team build it for you.`,
});

export default function PricingPage() {
  const now = new Date();
  return (
    <MarketingShell>
      <JsonLd data={productJsonLd(isPromoActive(now))} />
      <JsonLd data={faqJsonLd(PRICING_FAQ)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Pricing", path: "/pricing" }])} />
      <section className="mx-auto max-w-6xl px-4 pt-14">
        <h1 className="text-center text-4xl font-semibold tracking-tight sm:text-5xl">
          Pricing that <span className="font-serif font-normal italic text-koi-deep">grows with you</span>
        </h1>
        <div className="mt-10">
          <PricingTable plans={offeredPlans(now)} launch={isPromoActive(now)} endLabel={promoEndLabel()} />
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 pt-20">
        <h2 className="mb-6 text-2xl font-semibold">Pricing questions</h2>
        <Faq items={PRICING_FAQ} />
      </section>
    </MarketingShell>
  );
}

import type { Metadata } from "next";

import MarketingShell from "@/components/marketing/MarketingShell";
import JsonLd from "@/components/seo/JsonLd";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/marketing/seo";
import TemplateGallery from "@/components/marketing/TemplateGallery";

export const metadata: Metadata = pageMetadata({
  path: "/templates",
  title: "24 Website Templates for Nigerian Businesses | Sulva Sites",
  shareTitle: "24 website designs for Nigerian businesses",
  description: "Website designs for restaurants, fashion and online shops, salons, clinics, schools, churches, real estate, car dealers and more. Preview each one, then make it yours.",
});

export default function TemplatesPage() {
  return (
    <MarketingShell>
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Templates", path: "/templates" }])} />
      <section className="mx-auto max-w-6xl px-4 pt-14">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Find your <span className="font-serif font-normal italic text-koi-deep">look</span>
        </h1>
        <p className="mt-3 max-w-xl text-koi-ink/70">Open any design to click around a full demo site. Your words, photos and colours replace the samples.</p>
        <div className="mt-10"><TemplateGallery /></div>
      </section>
    </MarketingShell>
  );
}

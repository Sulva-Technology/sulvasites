import type { Metadata } from "next";
import { Suspense } from "react";

import MarketingShell from "@/components/marketing/MarketingShell";
import { pageMetadata } from "@/lib/marketing/seo";
import SignupWizard from "@/components/marketing/SignupWizard";

export const metadata: Metadata = pageMetadata({
  path: "/signup",
  title: "Start Your Free 7-Day Trial | Sulva Sites",
  shareTitle: "Build your business website in minutes",
  description: "Answer a few questions about your business and get a live website in minutes. 7 days free, no card.",
});

export default function SignupPage() {
  return (
    <MarketingShell>
      <Suspense fallback={null}>
        <SignupWizard />
      </Suspense>
    </MarketingShell>
  );
}

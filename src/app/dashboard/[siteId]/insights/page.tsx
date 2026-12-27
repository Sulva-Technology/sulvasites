"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import RoleGate from "@/components/dashboard/RoleGate";
import { useSite } from "@/components/dashboard/SiteShell";
import InsightsView from "@/components/insights/InsightsView";
import { apiFetch } from "@/components/shop-admin/common";
import { Card } from "@/components/ui/Card";
import { PLAN_INFO } from "@/lib/marketing/pricing";

export default function DashboardInsightsPage() {
  return (
    <RoleGate allow={["owner", "admin"]}>
      <Insights />
    </RoleGate>
  );
}

function Insights() {
  const { siteId } = useSite();
  const [included, setIncluded] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    // If the plan can't be read, show the page: the database makes the same check (migration 046).
    apiFetch<{ insightsIncluded?: boolean }>(`/api/billing/${siteId}`)
      .then((r) => r.data.insightsIncluded !== false, () => true)
      .then((ok) => { if (!cancelled) setIncluded(ok); });
    return () => { cancelled = true; };
  }, [siteId]);

  if (included === null) return <Card><p className="text-sm text-koi-ink/60">Loading…</p></Card>;
  return included ? <InsightsView siteId={siteId} /> : <InsightsLocked siteId={siteId} />;
}

function InsightsLocked({ siteId }: { siteId: string }) {
  const plan = PLAN_INFO.business.name;
  return (
    <Card>
      <h2 className="text-lg font-semibold text-koi-ink">Visitor insights come with {plan}</h2>
      <p className="mt-2 max-w-prose text-sm text-koi-ink/70">
        See how many people visit your site, which pages they read and where they come from. Visits to your
        site are already being counted, so your numbers from the last 90 days show as soon as you upgrade.
      </p>
      <Link href={`/dashboard/${siteId}/billing`} className="mt-4 inline-flex rounded-full bg-koi-deep px-5 py-3 text-sm font-medium text-white">
        See plans
      </Link>
    </Card>
  );
}

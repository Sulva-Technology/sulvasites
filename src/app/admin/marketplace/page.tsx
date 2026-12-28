"use client";

import { useState } from "react";

import { MarketplaceOverview } from "@/components/marketplace/MarketplaceOverview";
import { MarketplaceSearch } from "@/components/marketplace/MarketplaceSearch";
import { MarketplaceSellers } from "@/components/marketplace/MarketplaceSellers";
import { useShellHero } from "@/components/ui/AppShell";
import { PageHero } from "@/components/ui/PageHero";
import { StatusPill } from "@/components/ui/StatusPill";
import { Tabs } from "@/components/ui/Tabs";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "sellers", label: "Check sellers" },
  { id: "search", label: "Try the search" },
];

/** Super admins only (the API refuses everyone else). Shoppers have no way in yet. */
export default function AdminMarketplacePage() {
  const [tab, setTab] = useState("overview");
  useShellHero(
    <PageHero
      status={<StatusPill tone="draft" onDark>Only your team can see this</StatusPill>}
      title="Marketplace"
      accent="getting ready"
      subtitle="See where you have enough sellers to open, check who joins, and try the search."
    />,
  );
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Tabs label="Marketplace sections" items={TABS} active={tab} onChange={setTab} />
      {tab === "overview" ? <MarketplaceOverview /> : tab === "sellers" ? <MarketplaceSellers /> : <MarketplaceSearch />}
    </div>
  );
}

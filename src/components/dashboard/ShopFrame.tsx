"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { useSite } from "@/components/dashboard/SiteShell";
import UpgradeNudge from "@/components/dashboard/UpgradeNudge";
import type { ShopAdminProps } from "@/components/shop-admin/common";
import { templateSellsTickets, templateSupportsShop } from "@/templates/meta";

/**
 * Mounts a shop-admin component under /dashboard/[siteId]/shop. Renders nothing for templates without a shop.
 * `staffTo` redirects staff (who only see orders) to a section they may open.
 */
export default function ShopFrame({
  render,
  staffTo,
  noShopTo,
}: {
  render: (props: ShopAdminProps) => ReactNode;
  staffTo?: string;
  /** Where to go on a website without a shop: its ticket orders sit under Events. */
  noShopTo?: string;
}) {
  const { siteId, role, site } = useSite();
  const router = useRouter();
  const base = `/dashboard/${siteId}/shop`;
  const shop = templateSupportsShop(site.template_key);
  const redirect = !shop ? (noShopTo ? `/dashboard/${siteId}${noShopTo}` : null) : role === "staff" && staffTo ? `${base}${staffTo}` : null;

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (!shop && !redirect) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        This website does not have a shop.
      </div>
    );
  }
  if (redirect) return <div className="text-sm text-koi-ink/60">Loading…</div>;
  return (
    <>
      {role !== "staff" ? <div className="mb-4"><UpgradeNudge siteId={siteId} reason="shop" /></div> : null}
      {render({ siteId, basePath: base, role, tickets: templateSellsTickets(site.template_key) })}
    </>
  );
}

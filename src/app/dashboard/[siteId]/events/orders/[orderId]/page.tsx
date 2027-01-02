"use client";

import { useParams } from "next/navigation";

import { useSite } from "@/components/dashboard/SiteShell";
import OrderDetail from "@/components/shop-admin/OrderDetail";

export default function Page() {
  const { siteId, role } = useSite();
  const params = useParams();
  return <OrderDetail siteId={siteId} basePath={`/dashboard/${siteId}/events`} role={role} section="events" orderId={typeof params?.orderId === "string" ? params.orderId : ""} />;
}

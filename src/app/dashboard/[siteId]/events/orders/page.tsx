"use client";

import { useSite } from "@/components/dashboard/SiteShell";
import EventOrders from "@/components/events/EventOrders";

export default function Page() {
  const { siteId, role } = useSite();
  return <EventOrders siteId={siteId} basePath={`/dashboard/${siteId}/events`} role={role} section="events" />;
}

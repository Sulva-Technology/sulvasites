"use client";

import { useSite } from "@/components/dashboard/SiteShell";
import DoorCheckIn from "@/components/shop-admin/DoorCheckIn";

export default function Page() {
  const { siteId, role } = useSite();
  return <DoorCheckIn siteId={siteId} basePath={`/dashboard/${siteId}/events`} role={role} section="events" />;
}

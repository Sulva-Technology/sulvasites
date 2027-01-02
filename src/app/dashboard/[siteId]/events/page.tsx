"use client";

import { useSite } from "@/components/dashboard/SiteShell";
import EventsAdmin from "@/components/events/EventsAdmin";

export default function Page() {
  const { siteId, role, site } = useSite();
  return <EventsAdmin siteId={siteId} basePath={`/dashboard/${siteId}/events`} role={role} templateKey={site.template_key} />;
}

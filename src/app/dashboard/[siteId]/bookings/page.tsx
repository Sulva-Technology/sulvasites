"use client";

import BookingAdmin from "@/components/booking/BookingAdmin";
import { useSite } from "@/components/dashboard/SiteShell";

export default function Page() {
  const { siteId, role, site } = useSite();
  return <BookingAdmin siteId={siteId} role={role} templateKey={site.template_key} />;
}

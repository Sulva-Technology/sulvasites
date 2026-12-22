"use client";

import BookingAdmin from "@/components/booking/BookingAdmin";
import { useTemplateKey } from "@/components/business/useTemplateKey";
import { Card } from "@/components/ui/Card";

/** The owner's Bookings screen inside the admin area, which has to look up the template itself. */
export default function AdminBookings({ siteId }: { siteId: string }) {
  const { templateKey, failed } = useTemplateKey(siteId);
  if (failed) return <Card><p role="alert" className="text-sm text-red-700">Could not load this site.</p></Card>;
  if (!templateKey) return <Card><p className="text-sm text-koi-ink/60">Loading…</p></Card>;
  return <BookingAdmin siteId={siteId} role="admin" templateKey={templateKey} />;
}

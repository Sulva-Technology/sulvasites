"use client";

import { useSite } from "@/components/dashboard/SiteShell";
import WhatsAppPanel from "@/components/whatsapp/WhatsAppPanel";

export default function DashboardWhatsAppPage() {
  const { siteId } = useSite();
  return <WhatsAppPanel siteId={siteId} />;
}

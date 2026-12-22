import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PublicBookingPage from "@/components/site/PublicBookingPage";
import { buildBookingMetadata, loadBookingPage } from "@/lib/booking/page.server";

type Params = Promise<{ hostname: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const r = await loadBookingPage("hostname", (await params).hostname);
  return r ? buildBookingMetadata(r) : { title: "Page Not Found" };
}

export default async function CustomDomainBookPage({ params }: { params: Params }) {
  const r = await loadBookingPage("hostname", (await params).hostname);
  if (!r) notFound();
  return <PublicBookingPage {...r} />;
}

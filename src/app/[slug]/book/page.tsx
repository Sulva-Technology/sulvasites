import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PublicBookingPage from "@/components/site/PublicBookingPage";
import { buildBookingMetadata, loadBookingPage } from "@/lib/booking/page.server";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const r = await loadBookingPage("slug", (await params).slug);
  return r ? buildBookingMetadata(r) : { title: "Page Not Found" };
}

export default async function SlugBookPage({ params }: { params: Params }) {
  const r = await loadBookingPage("slug", (await params).slug);
  if (!r) notFound();
  return <PublicBookingPage {...r} />;
}

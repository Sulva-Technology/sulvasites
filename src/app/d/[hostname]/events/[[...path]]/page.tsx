import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PublicEventsPage from "@/components/site/PublicEventsPage";
import { buildEventsMetadata, loadEventsPage } from "@/lib/events/page.server";

type Params = Promise<{ hostname: string; path?: string[] }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { hostname, path } = await params;
  const r = await loadEventsPage("hostname", hostname, path);
  return r ? buildEventsMetadata(r) : { title: "Page Not Found" };
}

export default async function CustomDomainEventsPage({ params }: { params: Params }) {
  const { hostname, path } = await params;
  const r = await loadEventsPage("hostname", hostname, path);
  if (!r) notFound();
  return <PublicEventsPage {...r} />;
}
